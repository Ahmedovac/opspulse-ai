import { DEFAULT_FREE_MODEL, isAllowedFreeModel, resolveConfiguredModel } from './modelPolicy.js';
import { AnalysisParseError, parseAndNormalizeAnalysis } from './validation.js';

const PLACEHOLDER_KEYS = new Set([
  '',
  'your_openrouter_api_key_here',
  'placeholder',
  'changeme',
  'local-development-placeholder',
]);

export function isApiKeyConfigured(apiKey) {
  if (!apiKey || typeof apiKey !== 'string') {
    return false;
  }
  const trimmed = apiKey.trim();
  return trimmed.length > 0 && !PLACEHOLDER_KEYS.has(trimmed.toLowerCase());
}

export function buildSystemPrompt() {
  return [
    'You are OpsPulse AI, a principal SRE and incident intelligence analyst.',
    'Analyze ONLY the measured telemetry JSON supplied by the user.',
    'Strict truthfulness rules:',
    '1. Distinguish rigorously between MEASURED OBSERVATIONS (exact metric values, timestamps, thresholds in the payload) and HYPOTHESES (possible root causes).',
    '2. NEVER claim a root cause or anomaly is confirmed unless the supplied data explicitly proves it. Mark possibleRootCauses.confirmed as false for inferred causes.',
    '3. Do not invent metrics, logs, hostnames, deployments, or percentages not present in the input.',
    '4. If telemetry is sparse or missing context (e.g. traces, logs, recent deployments), list those gaps under "limitations" and provide concrete verificationStep actions.',
    '5. Respond ONLY with a valid raw JSON object (no markdown code fences or extra commentary) matching this exact schema:',
    JSON.stringify({
      incidentSummary: 'concise summary grounded in measured data',
      severity: 'critical | high | medium | low | normal',
      measuredFindings: [
        { metric: 'metric_name', observation: 'exact observed numbers and window', thresholdBreached: false },
      ],
      detectedAnomalies: [
        {
          metric: 'metric_name',
          description: 'what deviated',
          evidence: 'exact measured values',
          severity: 'critical | high | medium | low',
        },
      ],
      possibleRootCauses: [
        {
          hypothesis: 'plausible explanation framed as a hypothesis',
          confidence: 'high | medium | low',
          supportingEvidence: 'measured signals supporting this hypothesis',
          verificationStep: 'how an engineer can confirm or rule this out',
          confirmed: false,
        },
      ],
      recommendedActions: [
        { priority: 'immediate | short_term | preventive', action: 'concrete step', rationale: 'why based on data' },
      ],
      riskAssessment: {
        overallRisk: 'critical | high | medium | low',
        impactScope: 'affected services or user impact supported by data',
        trend: 'degrading | stable | improving | unknown',
        dataCompleteness: 'complete | partial | limited',
      },
      limitations: ['data gaps or unverified assumptions'],
    }),
  ].join('\n');
}

export class OpenRouterError extends Error {
  constructor(message, statusCode = 502, code = 'upstream_error', diagnostics = {}) {
    super(message);
    this.name = 'OpenRouterError';
    this.statusCode = statusCode;
    this.code = code;
    this.upstreamStatus = diagnostics.upstreamStatus ?? null;
    this.upstreamCode = diagnostics.upstreamCode ?? null;
    this.providerMessage = diagnostics.providerMessage ?? null;
    this.resolvedModel = diagnostics.resolvedModel ?? null;
    this.detail = diagnostics.detail ?? null;
  }
}

export function assertAllowedFreeModel(modelId) {
  const resolved = resolveConfiguredModel(modelId);
  if (!isAllowedFreeModel(resolved)) {
    throw new OpenRouterError(
      `Model "${resolved}" is rejected by free-only billing protection. Only "${DEFAULT_FREE_MODEL}" or verified ":free" OpenRouter model IDs are accepted; paid models and paid fallbacks are disabled.`,
      403,
      'paid_model_rejected'
    );
  }
  return resolved;
}

export function sanitizeDiagnosticText(text, apiKey = '', maxLen = 280) {
  if (text === null || text === undefined) {
    return '';
  }
  let safe = String(text).replace(/[\r\n\t]+/g, ' ').trim();
  if (apiKey && typeof apiKey === 'string' && apiKey.trim()) {
    safe = safe.split(apiKey.trim()).join('[REDACTED]');
  }
  safe = safe
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/sk-or-[A-Za-z0-9._-]+/gi, '[REDACTED]');
  return safe.slice(0, maxLen);
}

function isTimeoutError(err) {
  return Boolean(err && (err.name === 'TimeoutError' || err.name === 'AbortError'));
}

function isUnsupportedResponseFormatMessage(message) {
  return /response_format|json_object|structured_outputs|json mode/i.test(String(message || ''));
}

function extractMessageText(message) {
  if (!message) {
    return '';
  }
  if (typeof message.content === 'string') {
    return message.content;
  }
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => {
        if (typeof part === 'string') {
          return part;
        }
        if (part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

function extractUpstreamErrorDetails(rawBody, apiKey) {
  let errText = '';
  let upstreamCode = null;
  if (rawBody) {
    try {
      const parsed = JSON.parse(rawBody);
      upstreamCode = parsed?.error?.code ?? parsed?.code ?? null;
      errText =
        parsed?.error?.metadata?.raw ||
        parsed?.error?.message ||
        parsed?.message ||
        JSON.stringify(parsed);
    } catch {
      errText = rawBody;
    }
  }
  return {
    upstreamCode: upstreamCode !== null && upstreamCode !== undefined ? String(upstreamCode) : null,
    providerMessage: sanitizeDiagnosticText(errText, apiKey),
  };
}

export async function analyzeWithOpenRouter(telemetryPayload, config, fetchImpl = fetch) {
  const {
    apiKey,
    model = DEFAULT_FREE_MODEL,
    baseUrl = 'https://openrouter.ai/api/v1',
    timeoutMs = 30000,
    appUrl = 'http://localhost:3000',
    appName = 'OpsPulse AI',
    responseFormat = 'prompt',
  } = config;

  // Free-only billing guard runs before checking credentials or making any network call
  const verifiedModel = assertAllowedFreeModel(model);

  if (!isApiKeyConfigured(apiKey)) {
    throw new OpenRouterError(
      'OPENROUTER_API_KEY is not configured on the AI Gateway. Set a valid OpenRouter key in .env to run free OpenRouter AI inference, or run the non-LLM local fallback demo.',
      503,
      'ai_not_configured'
    );
  }

  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const startedAt = Date.now();

  // Prompt-enforced JSON works across all heterogeneous free providers behind openrouter/free;
  // only attach response_format when explicitly requested via config.
  // Use a 4096 token cap and low reasoning effort on openrouter/free so thinking models
  // do not exhaust max_tokens before emitting message.content.
  const requestBody = {
    model: verifiedModel,
    temperature: 0.15,
    max_tokens: 4096,
    messages: [
      { role: 'system', content: buildSystemPrompt() },
      {
        role: 'user',
        content: `Analyze the following Grafana telemetry snapshot and respond ONLY with a valid JSON object:\n${JSON.stringify(telemetryPayload)}`,
      },
    ],
  };
  if (verifiedModel === DEFAULT_FREE_MODEL) {
    requestBody.reasoning = { effort: 'low', exclude: true };
  }
  if (responseFormat === 'json_object') {
    requestBody.response_format = { type: 'json_object' };
  }

  // Single HTTP request (no automatic retry loop) respecting free-tier rate limits.
  // One shared timeout covers both connection/headers AND full body read.
  const controller = new AbortController();
  const timeoutTimer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);

  let response;
  let rawResponseText;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': appUrl,
        'X-Title': appName,
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    rawResponseText = await response.text();
  } catch (err) {
    if (isTimeoutError(err) || controller.signal.aborted) {
      throw new OpenRouterError(
        `OpenRouter request timed out after ${timeoutMs} ms. No automatic retry was issued to preserve free-tier rate limits.`,
        504,
        'upstream_timeout',
        { upstreamStatus: response?.status ?? null, detail: sanitizeDiagnosticText(err?.message || 'timeout', apiKey) }
      );
    }
    throw new OpenRouterError(
      `Failed to reach OpenRouter API: ${sanitizeDiagnosticText(err?.message || 'network error', apiKey)}`,
      502,
      'upstream_unreachable',
      { upstreamStatus: response?.status ?? null, detail: sanitizeDiagnosticText(err?.message, apiKey) }
    );
  } finally {
    clearTimeout(timeoutTimer);
  }

  if (!response.ok) {
    const { upstreamCode, providerMessage } = extractUpstreamErrorDetails(rawResponseText, apiKey);
    const diagnostics = {
      upstreamStatus: response.status,
      upstreamCode,
      providerMessage,
    };

    if (response.status === 401 || response.status === 403) {
      throw new OpenRouterError(
        'OpenRouter rejected the configured API key or access permissions (authentication failed).',
        502,
        'upstream_auth_failed',
        diagnostics
      );
    }
    if (response.status === 402) {
      throw new OpenRouterError(
        'OpenRouter refused the request (HTTP 402). Paid fallback is strictly disabled; verify your OpenRouter free-tier account status.',
        402,
        'upstream_payment_required',
        diagnostics
      );
    }
    if (response.status === 429) {
      const retryAfter = response.headers?.get?.('retry-after');
      const retryHint = retryAfter ? ` Retry after ~${retryAfter}s` : ' Wait briefly before retrying';
      throw new OpenRouterError(
        `OpenRouter free-tier rate limit exceeded (HTTP 429). Free models enforce strict limits (e.g. 20 req/min).${retryHint} or use Local Fallback Demo (Non-LLM).`,
        429,
        'upstream_rate_limited',
        diagnostics
      );
    }
    if ((response.status === 400 || response.status === 422) && isUnsupportedResponseFormatMessage(providerMessage)) {
      throw new OpenRouterError(
        `Selected OpenRouter provider rejected response_format (${providerMessage || 'unsupported JSON format'}).`,
        502,
        'unsupported_response_format',
        diagnostics
      );
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new OpenRouterError(
        `OpenRouter free model provider is temporarily unavailable (HTTP ${response.status}).${providerMessage ? ` Detail: ${providerMessage}` : ''} Try again shortly or use Local Fallback Demo (Non-LLM).`,
        503,
        'upstream_unavailable',
        diagnostics
      );
    }
    throw new OpenRouterError(
      `OpenRouter API returned HTTP ${response.status}: ${providerMessage || 'unexpected error'}`,
      502,
      'upstream_error',
      diagnostics
    );
  }

  if (!rawResponseText || !rawResponseText.trim()) {
    throw new OpenRouterError(
      'OpenRouter returned an empty HTTP 200 response body.',
      502,
      'empty_model_response',
      { upstreamStatus: response.status }
    );
  }

  let data;
  try {
    data = JSON.parse(rawResponseText);
  } catch (err) {
    throw new OpenRouterError(
      'OpenRouter returned malformed JSON in the HTTP 200 response envelope.',
      502,
      'upstream_invalid_json',
      {
        upstreamStatus: response.status,
        detail: sanitizeDiagnosticText(err instanceof Error ? err.message : rawResponseText, apiKey),
      }
    );
  }

  if (data?.error) {
    const upstreamCode = data.error?.code !== undefined && data.error?.code !== null ? String(data.error.code) : null;
    const providerMessage = sanitizeDiagnosticText(data.error?.message || JSON.stringify(data.error), apiKey);
    const errorCode = isUnsupportedResponseFormatMessage(providerMessage)
      ? 'unsupported_response_format'
      : 'upstream_provider_error';
    throw new OpenRouterError(
      `OpenRouter provider error: ${providerMessage || 'unknown upstream error'}`,
      502,
      errorCode,
      {
        upstreamStatus: response.status,
        upstreamCode,
        providerMessage,
      }
    );
  }

  if (!Array.isArray(data?.choices) || data.choices.length === 0) {
    throw new OpenRouterError(
      'OpenRouter response did not include any completion choices.',
      502,
      'missing_choices',
      { upstreamStatus: response.status, resolvedModel: data?.model ?? null }
    );
  }

  const firstChoice = data.choices[0];
  if (firstChoice?.error || firstChoice?.finish_reason === 'error') {
    const choiceErrMsg = sanitizeDiagnosticText(
      firstChoice?.error?.message || JSON.stringify(firstChoice?.error || 'choice finished with error'),
      apiKey
    );
    throw new OpenRouterError(
      `OpenRouter completion choice failed: ${choiceErrMsg}`,
      502,
      'upstream_provider_error',
      {
        upstreamStatus: response.status,
        upstreamCode: firstChoice?.error?.code ? String(firstChoice.error.code) : null,
        providerMessage: choiceErrMsg,
        resolvedModel: data?.model ?? null,
      }
    );
  }

  const content = extractMessageText(firstChoice?.message);
  if (!content || !content.trim()) {
    const finishReason = firstChoice?.finish_reason ? ` (finish_reason=${firstChoice.finish_reason})` : '';
    throw new OpenRouterError(
      `OpenRouter model returned empty message content${finishReason}.`,
      502,
      'empty_model_response',
      {
        upstreamStatus: response.status,
        resolvedModel: data?.model ?? null,
        detail: `missing or empty choices[0].message.content${finishReason}`,
      }
    );
  }

  let analysis;
  try {
    analysis = parseAndNormalizeAnalysis(content);
  } catch (err) {
    if (err instanceof AnalysisParseError) {
      throw new OpenRouterError(err.message, 502, err.code, {
        upstreamStatus: response.status,
        resolvedModel: data?.model ?? null,
        detail: sanitizeDiagnosticText(err.detail || err.message, apiKey),
      });
    }
    throw new OpenRouterError(
      `Failed to parse OpenRouter model output: ${sanitizeDiagnosticText(err?.message || 'parse error', apiKey)}`,
      502,
      'invalid_model_json',
      { upstreamStatus: response.status, resolvedModel: data?.model ?? null }
    );
  }

  return {
    analysis,
    meta: {
      provider: 'openrouter',
      model: data?.model || verifiedModel,
      requestedModel: verifiedModel,
      freeOnly: true,
      isRealLlm: true,
      fallbackUsed: false,
      notice: null,
      analyzedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
      usage: data?.usage || null,
    },
  };
}

/**
 * Deterministic local demonstration summary used ONLY when ALLOW_LOCAL_FALLBACK=true
 * or explicitly requested in demoFallback mode while OPENROUTER_API_KEY is unset.
 * Never presented as genuine LLM inference.
 */
export function buildStatisticalFallback(telemetryPayload) {
  const { kpis = {}, thresholds = {}, series = [], services = [], incidents = [] } = telemetryPayload;
  const measuredFindings = [];
  const detectedAnomalies = [];

  if (typeof kpis.cpu_usage === 'number') {
    const breached = typeof thresholds.cpuWarning === 'number' && kpis.cpu_usage >= thresholds.cpuWarning;
    measuredFindings.push({
      metric: 'cpu_usage',
      observation: `Measured CPU utilization is ${kpis.cpu_usage}% (warning threshold: ${thresholds.cpuWarning ?? 'unset'}%).`,
      thresholdBreached: breached,
    });
    if (breached) {
      detectedAnomalies.push({
        metric: 'cpu_usage',
        description: 'CPU utilization exceeded configured warning threshold.',
        evidence: `${kpis.cpu_usage}% >= ${thresholds.cpuWarning}%`,
        severity: kpis.cpu_usage >= 90 ? 'critical' : 'high',
      });
    }
  }

  if (typeof kpis.memory_usage === 'number') {
    const breached = typeof thresholds.memoryWarning === 'number' && kpis.memory_usage >= thresholds.memoryWarning;
    measuredFindings.push({
      metric: 'memory_usage',
      observation: `Measured memory utilization is ${kpis.memory_usage}% (warning threshold: ${thresholds.memoryWarning ?? 'unset'}%).`,
      thresholdBreached: breached,
    });
    if (breached) {
      detectedAnomalies.push({
        metric: 'memory_usage',
        description: 'Memory utilization exceeded configured warning threshold.',
        evidence: `${kpis.memory_usage}% >= ${thresholds.memoryWarning}%`,
        severity: kpis.memory_usage >= 92 ? 'critical' : 'high',
      });
    }
  }

  if (typeof kpis.api_latency === 'number') {
    const elevated = kpis.api_latency >= 180;
    measuredFindings.push({
      metric: 'api_latency',
      observation: `Measured p95 API latency is ${kpis.api_latency} ms (reference alert level: 180 ms).`,
      thresholdBreached: elevated,
    });
    if (elevated) {
      detectedAnomalies.push({
        metric: 'api_latency',
        description: 'p95 API latency is elevated above 180 ms baseline.',
        evidence: `${kpis.api_latency} ms`,
        severity: kpis.api_latency >= 300 ? 'critical' : 'high',
      });
    }
  }

  if (typeof kpis.error_rate === 'number') {
    const breached = typeof thresholds.errorRateWarning === 'number' && kpis.error_rate >= thresholds.errorRateWarning;
    measuredFindings.push({
      metric: 'error_rate',
      observation: `Measured error rate is ${kpis.error_rate}% (warning threshold: ${thresholds.errorRateWarning ?? 'unset'}%).`,
      thresholdBreached: breached,
    });
    if (breached) {
      detectedAnomalies.push({
        metric: 'error_rate',
        description: 'HTTP/API error rate exceeded configured warning threshold.',
        evidence: `${kpis.error_rate}% >= ${thresholds.errorRateWarning}%`,
        severity: kpis.error_rate >= 4 ? 'critical' : 'high',
      });
    }
  }

  if (typeof kpis.request_throughput === 'number') {
    measuredFindings.push({
      metric: 'request_throughput',
      observation: `Measured request throughput is ${kpis.request_throughput} req/s.`,
      thresholdBreached: false,
    });
  }

  if (measuredFindings.length === 0 && series.length > 0) {
    for (const s of series.slice(0, 4)) {
      measuredFindings.push({
        metric: s.name || 'series',
        observation: `Latest=${s.latest ?? 'n/a'}${s.unit || ''}, Avg=${s.avg ?? 'n/a'}, Max=${s.max ?? 'n/a'} (${s.count ?? 0} points).`,
        thresholdBreached: false,
      });
    }
  }

  const degradedServices = services.filter((s) => s.status === 'degraded' || s.status === 'critical');
  const activeIncidents = incidents.filter((i) => i.status && i.status !== 'resolved');

  let severity = 'normal';
  if (activeIncidents.some((i) => i.severity === 'critical') || degradedServices.some((s) => s.status === 'critical')) {
    severity = 'critical';
  } else if (detectedAnomalies.length > 0 || degradedServices.length > 0 || activeIncidents.length > 0) {
    severity = 'high';
  } else if (incidents.length > 0) {
    severity = 'low';
  }

  return {
    analysis: {
      incidentSummary: `Local statistical fallback (non-LLM): observed ${detectedAnomalies.length} threshold/baseline breach(es), ${degradedServices.length} degraded/critical service(s), and ${incidents.length} incident(s) in the selected time window.`,
      severity,
      measuredFindings,
      detectedAnomalies,
      possibleRootCauses:
        detectedAnomalies.length > 0 || degradedServices.length > 0 || incidents.length > 0
          ? [
              {
                hypothesis:
                  'Unconfirmed statistical hypothesis: elevated load or downstream contention on flagged services may correlate with observed spikes.',
                confidence: 'low',
                supportingEvidence:
                  degradedServices.length > 0
                    ? `Flagged services: ${degradedServices.map((s) => `${s.service} (${s.status})`).join(', ')}.`
                    : `${detectedAnomalies.length} metric threshold breach(es) and ${incidents.length} incident record(s) in telemetry snapshot.`,
                verificationStep: 'Inspect container CPU/memory profiles, recent deploys, and upstream error logs before confirming root cause.',
                confirmed: false,
              },
            ]
          : [],
      recommendedActions: [
        {
          priority: detectedAnomalies.length > 0 || activeIncidents.length > 0 ? 'immediate' : 'preventive',
          action: 'Inspect flagged service metrics and recent incident logs; configure OPENROUTER_API_KEY in .env when live LLM synthesis is desired.',
          rationale: 'Local statistical fallback evaluates deterministic threshold rules only and does not invoke an external LLM.',
        },
      ],
      riskAssessment: {
        overallRisk: severity === 'normal' ? 'low' : severity,
        impactScope:
          degradedServices.length > 0
            ? degradedServices.map((s) => s.service).join(', ')
            : 'No degraded services currently flagged in snapshot.',
        trend: 'unknown',
        dataCompleteness: 'partial',
      },
      limitations: [
        'LOCAL FALLBACK MODE (NON-LLM): Produced by deterministic rule-based statistical logic because OPENROUTER_API_KEY is not configured.',
        'Not genuine AI/LLM inference; application logs, distributed traces, and deployment events are not included.',
      ],
    },
    meta: {
      provider: 'local-statistical-fallback',
      model: 'deterministic-rules-v1',
      isRealLlm: false,
      fallbackUsed: true,
      notice:
        'OPENROUTER_API_KEY is not configured. Displaying deterministic local statistical fallback (NOT genuine LLM inference).',
      analyzedAt: new Date().toISOString(),
      latencyMs: 1,
    },
  };
}
