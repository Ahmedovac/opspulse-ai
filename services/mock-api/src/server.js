import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  METRIC_DEFINITIONS,
  SERVICES,
  generateIncidents,
  generateServicesHealth,
  generateSystemOverview,
  generateTimeSeries,
  generateTopology,
  normalizeMetricKey,
  toCsv,
} from './dataGenerator.js';
import { attachWebSocketServer } from './wsServer.js';

const DEFAULT_API_KEY = process.env.OPSPULSE_API_KEY || 'local-development-placeholder';

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendCsv(res, statusCode, csvText, filename) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `inline; filename="${filename}"`,
    'Content-Length': Buffer.byteLength(csvText),
    'Cache-Control': 'no-store',
  });
  res.end(csvText);
}

function constantTimeMatch(provided, expected) {
  if (!provided || !expected) {
    return false;
  }
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function extractApiKey(req) {
  const xApiKey = req.headers['x-api-key'];
  if (typeof xApiKey === 'string' && xApiKey.trim()) {
    return xApiKey.trim();
  }
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function wantsCsv(pathname, searchParams, acceptHeader) {
  if (pathname.endsWith('.csv')) {
    return true;
  }
  const fmt = searchParams.get('format');
  if (fmt && fmt.toLowerCase() === 'csv') {
    return true;
  }
  if (fmt && fmt.toLowerCase() === 'json') {
    return false;
  }
  return typeof acceptHeader === 'string' && acceptHeader.toLowerCase().includes('text/csv');
}

export function createMockApiServer({ apiKey = DEFAULT_API_KEY, requireWsKey = false } = {}) {
  const validKeys = String(apiKey)
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  const server = http.createServer((req, res) => {
    const method = req.method || 'GET';
    const requestUrl = new URL(req.url || '/', 'http://localhost');
    const rawPath = requestUrl.pathname;
    const cleanPath = rawPath.endsWith('.csv') ? rawPath.slice(0, -4) : rawPath;
    const isCsv = wantsCsv(rawPath, requestUrl.searchParams, req.headers.accept);

    if (method !== 'GET') {
      return sendJson(res, 405, { error: 'method_not_allowed', message: 'Only GET requests are supported.' });
    }

    // Unauthenticated Docker container health probe
    if (cleanPath === '/health') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      return sendJson(res, 200, {
        status: 'ok',
        service: 'opspulse-mock-api',
        version: '1.1.0',
        wsEndpoint: '/ws/telemetry',
        supportedAggregations: ['none', 'moving_avg', 'ema', 'delta'],
        timestamp: new Date().toISOString(),
      });
    }

    if (!cleanPath.startsWith('/api/v1')) {
      return sendJson(res, 404, { error: 'not_found', message: `Unknown route: ${rawPath}` });
    }

    // Enforce API key on all /api/v1 routes
    const providedKey = extractApiKey(req);
    const authorized = validKeys.some((expected) => constantTimeMatch(providedKey, expected));
    if (!authorized) {
      return sendJson(res, 401, {
        error: 'unauthorized',
        message: 'Invalid or missing API key. Provide X-API-Key or Authorization: Bearer <key>.',
      });
    }

    const from = requestUrl.searchParams.get('from');
    const to = requestUrl.searchParams.get('to');
    const intervalMs = requestUrl.searchParams.get('intervalMs') || requestUrl.searchParams.get('interval');
    const service = requestUrl.searchParams.get('service') || 'all';
    const metricParam = requestUrl.searchParams.get('metric') || 'all';
    const limit = requestUrl.searchParams.get('limit') || '50';
    const severity = requestUrl.searchParams.get('severity') || 'all';
    const aggregation = requestUrl.searchParams.get('aggregation') || 'none';
    const aggWindow = requestUrl.searchParams.get('window') || '5';

    if (cleanPath === '/api/v1/health') {
      return sendJson(res, 200, {
        status: 'ok',
        authenticated: true,
        service: 'opspulse-mock-api',
        availableMetrics: Object.keys(METRIC_DEFINITIONS),
        services: SERVICES.map((s) => s.name),
        formats: ['json', 'csv'],
        wsEndpoint: '/ws/telemetry',
        supportedAggregations: ['none', 'moving_avg', 'ema', 'delta'],
        timestamp: new Date().toISOString(),
      });
    }

    if (cleanPath === '/api/v1/topology') {
      return sendJson(res, 200, generateTopology({ at: to }));
    }

    if (cleanPath === '/api/v1/metrics/overview' || cleanPath === '/api/v1/system/metrics') {
      const overview = generateSystemOverview({ from, to, service });
      if (isCsv) {
        const csv = toCsv(
          [overview],
          [
            'timestamp',
            'overall_status',
            'health_score',
            'cpu_usage',
            'memory_usage',
            'api_latency_ms',
            'error_rate_pct',
            'request_throughput_rps',
            'active_incidents',
            'total_incidents_in_window',
            'healthy_services',
            'degraded_services',
            'critical_services',
            'total_services',
          ]
        );
        return sendCsv(res, 200, csv, 'system-overview.csv');
      }
      return sendJson(res, 200, overview);
    }

    if (cleanPath === '/api/v1/services') {
      const result = generateServicesHealth({ at: to, service });
      if (isCsv) {
        const csv = toCsv(result.services, [
          'service',
          'status',
          'region',
          'cpu_usage',
          'memory_usage',
          'api_latency_ms',
          'error_rate_pct',
          'throughput_rps',
          'uptime_pct',
          'last_updated',
        ]);
        return sendCsv(res, 200, csv, 'services-health.csv');
      }
      return sendJson(res, 200, result);
    }

    if (cleanPath === '/api/v1/incidents') {
      const result = generateIncidents({ from, to, service, limit, severity });
      if (isCsv) {
        const csv = toCsv(result.incidents, [
          'id',
          'timestamp',
          'resolved_at',
          'severity',
          'status',
          'service',
          'title',
          'summary',
          'affected_metric',
          'peak_value',
          'duration_minutes',
        ]);
        return sendCsv(res, 200, csv, 'incidents.csv');
      }
      return sendJson(res, 200, result);
    }

    // Dedicated single-metric shortcuts & general timeseries endpoint
    const metricRouteMap = {
      '/api/v1/metrics/cpu': 'cpu_usage',
      '/api/v1/metrics/memory': 'memory_usage',
      '/api/v1/metrics/latency': 'api_latency',
      '/api/v1/metrics/error-rate': 'error_rate',
      '/api/v1/metrics/throughput': 'request_throughput',
    };

    const effectiveMetric =
      metricRouteMap[cleanPath] ||
      (cleanPath === '/api/v1/metrics/timeseries' || cleanPath === '/api/v1/timeseries' ? metricParam : null);

    if (effectiveMetric !== null) {
      if (effectiveMetric !== 'all') {
        const requested = String(effectiveMetric)
          .split(',')
          .map((m) => normalizeMetricKey(m.trim()));
        const invalid = requested.filter((m) => !METRIC_DEFINITIONS[m]);
        if (invalid.length > 0) {
          return sendJson(res, 400, {
            error: 'invalid_metric',
            message: `Unknown metric(s): ${invalid.join(', ')}. Supported: ${Object.keys(METRIC_DEFINITIONS).join(', ')}, all`,
          });
        }
      }

      const series = generateTimeSeries({
        from,
        to,
        intervalMs,
        metric: effectiveMetric,
        service,
        aggregation,
        window: aggWindow,
      });

      if (isCsv) {
        const csv = toCsv(series.datapoints, ['timestamp', 'service', 'metric', 'value', 'unit']);
        return sendCsv(res, 200, csv, `timeseries-${effectiveMetric}.csv`);
      }
      return sendJson(res, 200, series);
    }

    return sendJson(res, 404, { error: 'not_found', message: `Unknown API endpoint: ${rawPath}` });
  });

  attachWebSocketServer(server, {
    apiKey,
    requireKey: requireWsKey || process.env.OPSPULSE_WS_REQUIRE_KEY === 'true',
  });

  return server;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.PORT || 4000);
  const server = createMockApiServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`[opspulse-mock-api] listening on http://0.0.0.0:${port}`);
  });
}
