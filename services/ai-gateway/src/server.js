import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { isAllowedFreeModel, resolveConfiguredModel } from './modelPolicy.js';
import {
  OpenRouterError,
  analyzeWithOpenRouter,
  buildStatisticalFallback,
  isApiKeyConfigured,
  sanitizeDiagnosticText,
} from './openrouter.js';
import { validateAnalyzeRequest } from './validation.js';

function readConfig(overrides = {}) {
  return {
    port: Number(overrides.port ?? process.env.PORT ?? 4001),
    apiKey: overrides.apiKey ?? process.env.OPENROUTER_API_KEY ?? '',
    model: resolveConfiguredModel(overrides.model ?? process.env.OPENROUTER_MODEL),
    baseUrl: overrides.baseUrl ?? process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1',
    timeoutMs: Number(overrides.timeoutMs ?? process.env.OPENROUTER_TIMEOUT_MS ?? 30000),
    appUrl: overrides.appUrl ?? process.env.OPENROUTER_APP_URL ?? 'http://localhost:3000',
    appName: overrides.appName ?? process.env.OPENROUTER_APP_NAME ?? 'OpsPulse AI',
    maxBodyBytes: Number(overrides.maxBodyBytes ?? process.env.MAX_BODY_BYTES ?? 262144),
    corsOrigin: overrides.corsOrigin ?? process.env.CORS_ALLOWED_ORIGIN ?? 'http://localhost:3000',
    allowLocalFallback:
      overrides.allowLocalFallback ??
      String(process.env.ALLOW_LOCAL_FALLBACK || 'false').toLowerCase() === 'true',
    responseFormat: overrides.responseFormat ?? process.env.OPENROUTER_RESPONSE_FORMAT ?? 'prompt',
    fetchImpl: overrides.fetchImpl ?? fetch,
    logger: overrides.logger ?? null,
  };
}

function resolveRequestId(req) {
  const headerId = req.headers['x-request-id'];
  if (typeof headerId === 'string') {
    const trimmed = headerId.trim();
    if (/^[a-zA-Z0-9_-]{8,64}$/.test(trimmed)) {
      return trimmed;
    }
  }
  return randomUUID();
}

function logEvent(config, level, event, fields = {}) {
  const safeFields = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null) {
      continue;
    }
    safeFields[k] = typeof v === 'string' ? sanitizeDiagnosticText(v, config.apiKey, 300) : v;
  }

  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: 'opspulse-ai-gateway',
    event,
    ...safeFields,
  };

  if (typeof config.logger === 'function') {
    config.logger(entry);
    return;
  }

  const line = JSON.stringify(entry);
  if (level === 'error' || level === 'warn') {
    console.error(line);
  } else {
    console.log(line);
  }
}

function sendJson(res, statusCode, payload, corsOrigin, requestId = null) {
  const body = JSON.stringify(payload);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Request-Id',
  };
  if (requestId) {
    headers['X-Request-Id'] = requestId;
  }
  res.writeHead(statusCode, headers);
  res.end(body);
}

class PayloadTooLargeError extends Error {}
class InvalidJsonError extends Error {}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      req.resume();
      reject(new PayloadTooLargeError(`Request exceeds maximum allowed size of ${maxBytes} bytes.`));
      return;
    }

    const chunks = [];
    let received = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) {
        return;
      }
      received += chunk.length;
      if (received > maxBytes) {
        settled = true;
        req.destroy();
        reject(new PayloadTooLargeError(`Request exceeds maximum allowed size of ${maxBytes} bytes.`));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) {
        return;
      }
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        reject(new InvalidJsonError('Request body cannot be empty.'));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new InvalidJsonError('Request body must be valid JSON.'));
      }
    });

    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

export function createAiGatewayServer(overrides = {}) {
  const config = readConfig(overrides);

  return http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    const requestUrl = new URL(req.url || '/', 'http://localhost');

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': config.corsOrigin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }

    if (method === 'GET' && requestUrl.pathname === '/health') {
      const configured = isApiKeyConfigured(config.apiKey);
      const modelAllowed = isAllowedFreeModel(config.model);
      let mode = 'unconfigured';
      if (!modelAllowed) {
        mode = 'blocked_paid_model';
      } else if (configured) {
        mode = 'openrouter';
      } else if (config.allowLocalFallback) {
        mode = 'local_fallback';
      }
      return sendJson(
        res,
        200,
        {
          status: 'ok',
          service: 'opspulse-ai-gateway',
          version: '1.0.0',
          model: config.model,
          modelAllowed,
          freeOnlyEnforced: true,
          paidFallbacksAllowed: false,
          mode,
          openrouterConfigured: configured,
          localFallbackEnabled: config.allowLocalFallback,
          maxBodyBytes: config.maxBodyBytes,
          timeoutMs: config.timeoutMs,
          timestamp: new Date().toISOString(),
        },
        config.corsOrigin
      );
    }

    if (method === 'POST' && requestUrl.pathname === '/api/analyze') {
      const requestId = resolveRequestId(req);
      const startedAt = Date.now();
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        return sendJson(
          res,
          415,
          { error: 'unsupported_media_type', message: 'Content-Type must be application/json.', requestId },
          config.corsOrigin,
          requestId
        );
      }

      let body;
      try {
        body = await readJsonBody(req, config.maxBodyBytes);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          return sendJson(res, 413, { error: 'payload_too_large', message: err.message, requestId }, config.corsOrigin, requestId);
        }
        if (err instanceof InvalidJsonError) {
          return sendJson(res, 400, { error: 'invalid_json', message: err.message, requestId }, config.corsOrigin, requestId);
        }
        return sendJson(res, 400, { error: 'bad_request', message: 'Failed to read request body.', requestId }, config.corsOrigin, requestId);
      }

      const validation = validateAnalyzeRequest(body);
      if (!validation.valid) {
        return sendJson(
          res,
          400,
          {
            error: 'validation_error',
            message: 'Invalid telemetry analysis payload.',
            details: validation.errors,
            requestId,
          },
          config.corsOrigin,
          requestId
        );
      }

      const requestDemoFallback = Boolean(body?.demoFallback);
      if (requestDemoFallback || (!isApiKeyConfigured(config.apiKey) && config.allowLocalFallback)) {
        const fallbackResult = buildStatisticalFallback(validation.payload);
        logEvent(config, 'info', 'analyze_local_fallback', {
          requestId,
          latencyMs: Date.now() - startedAt,
          demoFallback: requestDemoFallback,
        });
        return sendJson(res, 200, fallbackResult, config.corsOrigin, requestId);
      }

      try {
        const result = await analyzeWithOpenRouter(validation.payload, config, config.fetchImpl);
        logEvent(config, 'info', 'analyze_succeeded', {
          requestId,
          requestedModel: result.meta?.requestedModel,
          resolvedModel: result.meta?.model,
          upstreamStatus: 200,
          latencyMs: Date.now() - startedAt,
        });
        return sendJson(res, 200, result, config.corsOrigin, requestId);
      } catch (err) {
        const latencyMs = Date.now() - startedAt;
        if (err instanceof OpenRouterError) {
          logEvent(config, 'error', 'analyze_failed', {
            requestId,
            errorCode: err.code,
            statusCode: err.statusCode,
            upstreamStatus: err.upstreamStatus,
            openrouterErrorCode: err.upstreamCode,
            providerErrorMessage: err.providerMessage,
            parseOrDetailError: err.detail || err.message,
            model: config.model,
            resolvedModel: err.resolvedModel,
            latencyMs,
          });
          return sendJson(
            res,
            err.statusCode,
            {
              error: err.code,
              message: err.message,
              requestId,
              fallbackAvailable: err.code !== 'paid_model_rejected',
            },
            config.corsOrigin,
            requestId
          );
        }

        const safeDetail = sanitizeDiagnosticText(err instanceof Error ? err.message : String(err), config.apiKey);
        logEvent(config, 'error', 'analyze_unexpected_error', {
          requestId,
          errorCode: 'internal_error',
          errorName: err?.name || 'Error',
          errorDetail: safeDetail,
          model: config.model,
          latencyMs,
        });
        return sendJson(
          res,
          500,
          {
            error: 'internal_error',
            message: `Unexpected failure while analyzing telemetry (${err?.name || 'Error'}: ${safeDetail || 'unknown error'}).`,
            requestId,
            fallbackAvailable: true,
          },
          config.corsOrigin,
          requestId
        );
      }
    }

    return sendJson(
      res,
      404,
      { error: 'not_found', message: `Unsupported route ${method} ${requestUrl.pathname}` },
      config.corsOrigin
    );
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const config = readConfig();
  const server = createAiGatewayServer(config);
  server.listen(config.port, '0.0.0.0', () => {
    console.log(
      `[opspulse-ai-gateway] listening on http://0.0.0.0:${config.port} (model=${config.model}, freeOnlyEnforced=true, modelAllowed=${isAllowedFreeModel(config.model)}, openrouterConfigured=${isApiKeyConfigured(config.apiKey)})`
    );
  });
}
