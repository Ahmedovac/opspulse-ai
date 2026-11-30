import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createAiGatewayServer } from '../src/server.js';
import { AnalysisParseError, parseAndNormalizeAnalysis } from '../src/validation.js';

const SAMPLE_PAYLOAD = {
  timeRange: { from: '2026-11-10T10:00:00Z', to: '2026-11-10T12:00:00Z' },
  thresholds: { cpuWarning: 75, memoryWarning: 80, errorRateWarning: 2.0 },
  kpis: {
    cpu_usage: 84.2,
    memory_usage: 78.5,
    api_latency: 235.4,
    error_rate: 3.1,
    request_throughput: 1890,
  },
  series: [
    {
      name: 'cpu_usage',
      unit: 'percent',
      latest: 84.2,
      min: 42.1,
      max: 89.6,
      avg: 64.5,
      count: 24,
      recentPoints: [{ time: '2026-11-10T11:55:00Z', value: 84.2 }],
    },
  ],
  services: [{ service: 'inference-worker', status: 'critical', cpu_usage: 89.6, error_rate_pct: 3.8 }],
  incidents: [
    {
      id: 'INC-1042',
      timestamp: '2026-11-10T11:45:00Z',
      severity: 'critical',
      status: 'active',
      service: 'inference-worker',
      title: 'Inference Worker saturation',
    },
  ],
};

async function startServer(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return `http://127.0.0.1:${addr.port}`;
}

test('GET /health reports default openrouter/free status without exposing API key', async () => {
  const secretKey = 'sk-or-v1-super-secret-value';
  const gw = createAiGatewayServer({ apiKey: secretKey });
  const baseUrl = await startServer(gw);
  try {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes(secretKey), 'Health endpoint must never expose API key');
    const json = JSON.parse(text);
    assert.equal(json.status, 'ok');
    assert.equal(json.openrouterConfigured, true);
    assert.equal(json.model, 'openrouter/free');
    assert.equal(json.modelAllowed, true);
    assert.equal(json.freeOnlyEnforced, true);
    assert.equal(json.paidFallbacksAllowed, false);
  } finally {
    gw.close();
  }
});

test('POST /api/analyze validates content-type, payload size, and required telemetry', async () => {
  const gw = createAiGatewayServer({ apiKey: 'sk-test-valid', maxBodyBytes: 512 });
  const baseUrl = await startServer(gw);
  try {
    const badType = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'hello',
    });
    assert.equal(badType.status, 415);

    const emptyTelemetry = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kpis: {}, series: [] }),
    });
    assert.equal(emptyTelemetry.status, 400);

    const oversized = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...SAMPLE_PAYLOAD, padding: 'x'.repeat(800) }),
    });
    assert.equal(oversized.status, 413);
  } finally {
    gw.close();
  }
});

test('POST /api/analyze returns 503 when OPENROUTER_API_KEY is missing or placeholder', async () => {
  const gw = createAiGatewayServer({ apiKey: 'your_openrouter_api_key_here', allowLocalFallback: false });
  const baseUrl = await startServer(gw);
  try {
    const res = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error, 'ai_not_configured');
    assert.equal(body.fallbackAvailable, true);
  } finally {
    gw.close();
  }
});

test('POST /api/analyze calls OpenRouter server-side with default openrouter/free and no paid fallback array', async () => {
  let receivedAuth = '';
  let receivedModel = '';
  let receivedModelsField = 'not-set';

  const mockOpenRouter = http.createServer(async (req, res) => {
    receivedAuth = req.headers.authorization || '';
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const reqJson = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    receivedModel = reqJson.model;
    receivedModelsField = reqJson.models;

    const modelPayload = {
      incidentSummary: 'CPU reached 84.2% and error rate reached 3.1% during active INC-1042.',
      severity: 'critical',
      measuredFindings: [
        { metric: 'cpu_usage', observation: 'Measured CPU at 84.2% above 75% threshold.', thresholdBreached: true },
      ],
      detectedAnomalies: [
        {
          metric: 'error_rate',
          description: 'Error rate elevated above 2% warning threshold.',
          evidence: 'Observed 3.1%',
          severity: 'high',
        },
      ],
      possibleRootCauses: [
        {
          hypothesis: 'Inference worker queue saturation may be driving elevated errors.',
          confidence: 'medium',
          supportingEvidence: 'inference-worker marked critical at 89.6% CPU and 3.8% error rate.',
          verificationStep: 'Inspect inference-worker queue depth and application error logs.',
          confirmed: false,
        },
      ],
      recommendedActions: [
        {
          priority: 'immediate',
          action: 'Check inference-worker logs and pod saturation.',
          rationale: 'Service is critical in the current window.',
        },
      ],
      riskAssessment: {
        overallRisk: 'critical',
        impactScope: 'inference-worker',
        trend: 'degrading',
        dataCompleteness: 'partial',
      },
      limitations: ['No application logs or trace spans included in metric snapshot.'],
    };

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        model: 'mistralai/mistral-small-3.1-24b-instruct:free',
        choices: [{ message: { content: '```json\n' + JSON.stringify(modelPayload) + '\n```' } }],
        usage: { prompt_tokens: 120, completion_tokens: 180, total_tokens: 300 },
      })
    );
  });

  const openRouterUrl = await startServer(mockOpenRouter);
  const gw = createAiGatewayServer({
    apiKey: 'sk-or-test-key-123',
    baseUrl: openRouterUrl,
  });
  const gwUrl = await startServer(gw);

  try {
    const res = await fetch(`${gwUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(res.status, 200);
    const rawText = await res.text();
    assert.ok(!rawText.includes('sk-or-test-key-123'), 'Response must never leak OPENROUTER_API_KEY');
    const json = JSON.parse(rawText);
    assert.equal(receivedAuth, 'Bearer sk-or-test-key-123');
    assert.equal(receivedModel, 'openrouter/free');
    assert.equal(receivedModelsField, undefined, 'Must not send paid fallback models array');
    assert.equal(json.meta.provider, 'openrouter');
    assert.equal(json.meta.requestedModel, 'openrouter/free');
    assert.equal(json.meta.freeOnly, true);
    assert.equal(json.meta.isRealLlm, true);
    assert.equal(json.meta.fallbackUsed, false);
    assert.equal(json.meta.notice, null);
    assert.equal(json.analysis.severity, 'critical');
    assert.equal(json.analysis.possibleRootCauses[0].confirmed, false);
    assert.equal(json.analysis.measuredFindings[0].thresholdBreached, true);
  } finally {
    gw.close();
    mockOpenRouter.close();
  }
});

test('POST /api/analyze returns 504 on OpenRouter timeout', async () => {
  const slowServer = http.createServer((_req, res) => {
    setTimeout(() => {
      res.writeHead(200);
      res.end('{}');
    }, 300);
  });
  const slowUrl = await startServer(slowServer);
  const gw = createAiGatewayServer({
    apiKey: 'sk-or-test-key-123',
    baseUrl: slowUrl,
    timeoutMs: 40,
  });
  const gwUrl = await startServer(gw);

  try {
    const res = await fetch(`${gwUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(res.status, 504);
    const json = await res.json();
    assert.equal(json.error, 'upstream_timeout');
  } finally {
    gw.close();
    slowServer.close();
  }
});

test('GET /health reports accurate mode across openrouter, local_fallback, and unconfigured', async () => {
  const unconfigured = createAiGatewayServer({ apiKey: '', allowLocalFallback: false });
  const fallbackOnly = createAiGatewayServer({ apiKey: '', allowLocalFallback: true });
  const openrouter = createAiGatewayServer({ apiKey: 'sk-or-live-key', allowLocalFallback: true });
  try {
    const [r1, r2, r3] = await Promise.all([
      fetch(`${await startServer(unconfigured)}/health`).then((r) => r.json()),
      fetch(`${await startServer(fallbackOnly)}/health`).then((r) => r.json()),
      fetch(`${await startServer(openrouter)}/health`).then((r) => r.json()),
    ]);
    assert.equal(r1.mode, 'unconfigured');
    assert.equal(r1.openrouterConfigured, false);
    assert.equal(r2.mode, 'local_fallback');
    assert.equal(r2.localFallbackEnabled, true);
    assert.equal(r3.mode, 'openrouter');
    assert.equal(r3.openrouterConfigured, true);
  } finally {
    unconfigured.close();
    fallbackOnly.close();
    openrouter.close();
  }
});

test('POST /api/analyze with ALLOW_LOCAL_FALLBACK=true clearly flags non-LLM fallback responses', async () => {
  const gw = createAiGatewayServer({ apiKey: '', allowLocalFallback: true });
  const baseUrl = await startServer(gw);
  try {
    const res = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.meta.provider, 'local-statistical-fallback');
    assert.equal(json.meta.isRealLlm, false);
    assert.equal(json.meta.fallbackUsed, true);
    assert.match(json.meta.notice, /NOT genuine LLM inference/i);
    assert.match(json.analysis.incidentSummary, /non-LLM/i);
    assert.equal(json.analysis.severity, 'critical');
    assert.ok(json.analysis.measuredFindings.some((f) => f.metric === 'cpu_usage' && f.thresholdBreached));
    assert.ok(json.analysis.possibleRootCauses.every((c) => c.confirmed === false));
  } finally {
    gw.close();
  }
});

test('POST /api/analyze supports explicit demoFallback when OPENROUTER_API_KEY is unset', async () => {
  const gw = createAiGatewayServer({ apiKey: 'placeholder', allowLocalFallback: false });
  const baseUrl = await startServer(gw);
  try {
    const res = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...SAMPLE_PAYLOAD, demoFallback: true }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.meta.isRealLlm, false);
    assert.equal(json.meta.fallbackUsed, true);
    assert.equal(json.meta.provider, 'local-statistical-fallback');
  } finally {
    gw.close();
  }
});

test('POST /api/analyze accepts explicit :free model variant and enforces freeOnly metadata', async () => {
  let receivedModel = '';
  let receivedModels = 'unset';

  const mockOpenRouter = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    receivedModel = body.model;
    receivedModels = body.models;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        model: receivedModel,
        choices: [
          {
            message: {
              content: JSON.stringify({
                incidentSummary: 'Observed CPU saturation during INC-1042.',
                severity: 'high',
                measuredFindings: [{ metric: 'cpu_usage', observation: '84.2%', thresholdBreached: true }],
                detectedAnomalies: [],
                possibleRootCauses: [],
                recommendedActions: [],
                riskAssessment: { overallRisk: 'high', impactScope: 'inference-worker', trend: 'degrading', dataCompleteness: 'partial' },
                limitations: ['Metrics snapshot only.'],
              }),
            },
          },
        ],
      })
    );
  });

  const openRouterUrl = await startServer(mockOpenRouter);
  const gw = createAiGatewayServer({
    apiKey: 'sk-or-test-free-variant',
    model: 'meta-llama/llama-3.3-70b-instruct:free',
    baseUrl: openRouterUrl,
  });
  const baseUrl = await startServer(gw);

  try {
    const res = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(receivedModel, 'meta-llama/llama-3.3-70b-instruct:free');
    assert.equal(receivedModels, undefined);
    assert.equal(json.meta.freeOnly, true);
    assert.equal(json.meta.requestedModel, 'meta-llama/llama-3.3-70b-instruct:free');
    assert.equal(json.meta.isRealLlm, true);
  } finally {
    gw.close();
    mockOpenRouter.close();
  }
});

test('Rejects paid model IDs and client model/models overrides without contacting OpenRouter', async () => {
  let upstreamCalls = 0;
  const mockOpenRouter = http.createServer((_req, res) => {
    upstreamCalls += 1;
    res.writeHead(200);
    res.end('{}');
  });
  const openRouterUrl = await startServer(mockOpenRouter);

  try {
    for (const paidModel of [
      'openai/gpt-4o-mini',
      'anthropic/claude-3.5-sonnet',
      'openrouter/auto',
      'openrouter/free,openai/gpt-4o',
    ]) {
      const gw = createAiGatewayServer({
        apiKey: 'sk-or-paid-guard-secret',
        model: paidModel,
        baseUrl: openRouterUrl,
      });
      const baseUrl = await startServer(gw);
      try {
        const health = await fetch(`${baseUrl}/health`).then((r) => r.json());
        assert.equal(health.modelAllowed, false, `${paidModel} must be marked disallowed`);
        assert.equal(health.mode, 'blocked_paid_model');
        assert.equal(health.freeOnlyEnforced, true);
        assert.equal(health.paidFallbacksAllowed, false);

        const analyze = await fetch(`${baseUrl}/api/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(SAMPLE_PAYLOAD),
        });
        assert.equal(analyze.status, 403, `${paidModel} must return 403`);
        const body = await analyze.json();
        assert.equal(body.error, 'paid_model_rejected');
        assert.equal(body.fallbackAvailable, false);
        assert.ok(!JSON.stringify(body).includes('sk-or-paid-guard-secret'));
      } finally {
        gw.close();
      }
    }

    const freeGw = createAiGatewayServer({
      apiKey: 'sk-or-free-key',
      model: 'openrouter/free',
      baseUrl: openRouterUrl,
    });
    const freeBaseUrl = await startServer(freeGw);
    try {
      const paidOverride = await fetch(`${freeBaseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...SAMPLE_PAYLOAD, model: 'openai/gpt-4o' }),
      });
      assert.equal(paidOverride.status, 400);
      const bodyOverride = await paidOverride.json();
      assert.equal(bodyOverride.error, 'validation_error');

      const fallbackArrayOverride = await fetch(`${freeBaseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...SAMPLE_PAYLOAD, models: ['openai/gpt-4o'] }),
      });
      assert.equal(fallbackArrayOverride.status, 400);
      const bodyArray = await fallbackArrayOverride.json();
      assert.equal(bodyArray.error, 'validation_error');
    } finally {
      freeGw.close();
    }

    assert.equal(upstreamCalls, 0, 'Blocked paid models and overrides must never invoke upstream OpenRouter');
  } finally {
    mockOpenRouter.close();
  }
});

test('Handles HTTP 429 rate limits and 503 unavailability gracefully without automatic retries and preserves manual fallback', async () => {
  let upstreamCalls = 0;
  let nextStatus = 429;
  const secretKey = 'sk-or-rate-limit-secret-999';

  const mockOpenRouter = http.createServer((_req, res) => {
    upstreamCalls += 1;
    if (nextStatus === 429) {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '12' });
      res.end(JSON.stringify({ error: { message: 'Rate limit exceeded for free-models-per-min' } }));
      return;
    }
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Upstream free provider temporarily overloaded' } }));
  });

  const openRouterUrl = await startServer(mockOpenRouter);
  const gw = createAiGatewayServer({
    apiKey: secretKey,
    model: 'openrouter/free',
    baseUrl: openRouterUrl,
  });
  const gwUrl = await startServer(gw);

  try {
    const rateRes = await fetch(`${gwUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(rateRes.status, 429);
    const rateText = await rateRes.text();
    assert.ok(!rateText.includes(secretKey), '429 error payload must never expose API key');
    const rateJson = JSON.parse(rateText);
    assert.equal(rateJson.error, 'upstream_rate_limited');
    assert.equal(rateJson.fallbackAvailable, true);
    assert.match(rateJson.message, /rate limit/i);
    assert.match(rateJson.message, /12s/i);
    assert.equal(upstreamCalls, 1, 'Must never automatically retry HTTP 429 on free tier');

    nextStatus = 503;
    const outageRes = await fetch(`${gwUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(outageRes.status, 503);
    const outageJson = await outageRes.json();
    assert.equal(outageJson.error, 'upstream_unavailable');
    assert.equal(outageJson.fallbackAvailable, true);
    assert.equal(upstreamCalls, 2, 'Must never automatically retry HTTP 503');

    const manualFallbackRes = await fetch(`${gwUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...SAMPLE_PAYLOAD, demoFallback: true }),
    });
    assert.equal(manualFallbackRes.status, 200);
    const manualFallbackJson = await manualFallbackRes.json();
    assert.equal(manualFallbackJson.meta.isRealLlm, false);
    assert.equal(manualFallbackJson.meta.fallbackUsed, true);
    assert.equal(manualFallbackJson.meta.provider, 'local-statistical-fallback');
    assert.equal(upstreamCalls, 2, 'Manual demoFallback must stay local without hitting OpenRouter');
  } finally {
    gw.close();
    mockOpenRouter.close();
  }
});

test('parseAndNormalizeAnalysis handles valid JSON, markdown fences, empty output, and malformed JSON', () => {
  const valid = parseAndNormalizeAnalysis(
    '```json\n{"incidentSummary":"CPU spike on worker","severity":"high","measuredFindings":[{"metric":"cpu_usage","observation":"88%","thresholdBreached":true}]}\n```'
  );
  assert.equal(valid.incidentSummary, 'CPU spike on worker');
  assert.equal(valid.severity, 'high');
  assert.equal(valid.measuredFindings[0].thresholdBreached, true);

  assert.throws(
    () => parseAndNormalizeAnalysis('   '),
    (err) => err instanceof AnalysisParseError && err.code === 'empty_model_response'
  );
  assert.throws(
    () => parseAndNormalizeAnalysis(null),
    (err) => err instanceof AnalysisParseError && err.code === 'empty_model_response'
  );
  assert.throws(
    () => parseAndNormalizeAnalysis('Here is my answer: {not valid json'),
    (err) => err instanceof AnalysisParseError && err.code === 'invalid_model_json'
  );
  assert.throws(
    () => parseAndNormalizeAnalysis('["not","an","object"]'),
    (err) => err instanceof AnalysisParseError && err.code === 'invalid_model_json'
  );
  assert.throws(
    () => parseAndNormalizeAnalysis('{"unrelated":"value"}'),
    (err) => err instanceof AnalysisParseError && err.code === 'json_normalization_error'
  );
});

test('POST /api/analyze handles body-read timeout after HTTP 200 headers as 504 upstream_timeout (not 500)', async () => {
  const logs = [];
  const slowBodyServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write('{"id":"gen-1","choices":[');
    // Intentionally stall before completing body
    setTimeout(() => {
      if (!res.writableEnded) {
        res.end(']}');
      }
    }, 300);
  });

  const slowUrl = await startServer(slowBodyServer);
  const gw = createAiGatewayServer({
    apiKey: 'sk-or-timeout-secret',
    baseUrl: slowUrl,
    timeoutMs: 50,
    logger: (entry) => logs.push(entry),
  });
  const gwUrl = await startServer(gw);

  try {
    const res = await fetch(`${gwUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(res.status, 504);
    const json = await res.json();
    assert.equal(json.error, 'upstream_timeout');
    assert.ok(json.requestId);
    assert.equal(json.fallbackAvailable, true);
    const errLog = logs.find((l) => l.event === 'analyze_failed');
    assert.ok(errLog);
    assert.equal(errLog.errorCode, 'upstream_timeout');
    assert.equal(errLog.upstreamStatus, 200);
    assert.equal(errLog.requestId, json.requestId);
  } finally {
    gw.close();
    slowBodyServer.close();
  }
});

test('POST /api/analyze returns diagnostic 502 errors for empty choices, empty content, invalid JSON, and provider HTTP/200 errors', async () => {
  const logs = [];
  let scenario = 'empty_choices';

  const mockOpenRouter = http.createServer((_req, res) => {
    if (scenario === 'empty_choices') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'gen-1', choices: [] }));
      return;
    }
    if (scenario === 'empty_content') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '' } }] }));
      return;
    }
    if (scenario === 'invalid_json_content') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'Unable to comply as plain text.' } }] }));
      return;
    }
    if (scenario === 'http_200_error') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 502, message: 'Provider returned error' } }));
      return;
    }
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'bad_request', message: 'Upstream rejected payload' } }));
  });

  const openRouterUrl = await startServer(mockOpenRouter);
  const gw = createAiGatewayServer({
    apiKey: 'sk-or-diag-test-key',
    baseUrl: openRouterUrl,
    logger: (entry) => logs.push(entry),
  });
  const gwUrl = await startServer(gw);

  try {
    const cases = [
      ['empty_choices', 'missing_choices'],
      ['empty_content', 'empty_model_response'],
      ['invalid_json_content', 'invalid_model_json'],
      ['http_200_error', 'upstream_provider_error'],
      ['http_400_error', 'upstream_error'],
    ];

    for (const [nextScenario, expectedError] of cases) {
      scenario = nextScenario;
      const res = await fetch(`${gwUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(SAMPLE_PAYLOAD),
      });
      assert.equal(res.status, 502, `${nextScenario} should return 502`);
      const json = await res.json();
      assert.equal(json.error, expectedError, `${nextScenario} error code mismatch`);
      assert.ok(json.requestId, `${nextScenario} must include requestId`);
      assert.equal(json.fallbackAvailable, true);
    }

    const failedLogs = logs.filter((l) => l.event === 'analyze_failed');
    assert.equal(failedLogs.length, 5);
    assert.ok(failedLogs.some((l) => l.openrouterErrorCode === '502' && l.upstreamStatus === 200));
    assert.ok(failedLogs.some((l) => l.openrouterErrorCode === 'bad_request' && l.upstreamStatus === 400));
  } finally {
    gw.close();
    mockOpenRouter.close();
  }
});

test('POST /api/analyze omits response_format by default for openrouter/free and classifies unsupported_response_format when enabled', async () => {
  let receivedResponseFormat = 'unset';
  let returnUnsupportedError = false;

  const mockOpenRouter = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    receivedResponseFormat = body.response_format;

    if (returnUnsupportedError) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: { code: 'invalid_parameter', message: 'response_format json_object is not supported by this provider' },
        })
      );
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        model: 'openrouter/free',
        choices: [
          {
            message: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    incidentSummary: 'Array-part content parsed cleanly.',
                    severity: 'high',
                    measuredFindings: [],
                  }),
                },
              ],
            },
          },
        ],
      })
    );
  });

  const openRouterUrl = await startServer(mockOpenRouter);
  const gwDefault = createAiGatewayServer({
    apiKey: 'sk-or-format-test-key',
    model: 'openrouter/free',
    baseUrl: openRouterUrl,
  });
  const gwStrict = createAiGatewayServer({
    apiKey: 'sk-or-format-test-key',
    model: 'openrouter/free',
    baseUrl: openRouterUrl,
    responseFormat: 'json_object',
  });

  const defaultUrl = await startServer(gwDefault);
  const strictUrl = await startServer(gwStrict);

  try {
    const okRes = await fetch(`${defaultUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(okRes.status, 200);
    assert.equal(receivedResponseFormat, undefined, 'openrouter/free must omit response_format by default');
    const okJson = await okRes.json();
    assert.equal(okJson.analysis.incidentSummary, 'Array-part content parsed cleanly.');

    returnUnsupportedError = true;
    const unsupportedRes = await fetch(`${strictUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(unsupportedRes.status, 502);
    assert.deepEqual(receivedResponseFormat, { type: 'json_object' });
    const unsupportedJson = await unsupportedRes.json();
    assert.equal(unsupportedJson.error, 'unsupported_response_format');
  } finally {
    gwDefault.close();
    gwStrict.close();
    mockOpenRouter.close();
  }
});

test('Structured diagnostic logs and error responses redact API keys, Bearer tokens, and sk-or secrets', async () => {
  const secretKey = 'sk-or-v1-leaked-secret-value-987654';
  const logs = [];

  const mockOpenRouter = http.createServer((_req, res) => {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: {
          code: 'upstream_failure',
          message: `Auth failed for Bearer ${secretKey} using key sk-or-v1-another-secret`,
        },
      })
    );
  });

  const openRouterUrl = await startServer(mockOpenRouter);
  const gw = createAiGatewayServer({
    apiKey: secretKey,
    baseUrl: openRouterUrl,
    logger: (entry) => logs.push(entry),
  });
  const gwUrl = await startServer(gw);

  try {
    const res = await fetch(`${gwUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(res.status, 502);
    const rawBody = await res.text();
    const serializedLogs = JSON.stringify(logs);

    assert.ok(!rawBody.includes(secretKey), 'HTTP error response must redact configured apiKey');
    assert.ok(!rawBody.includes('sk-or-v1-another-secret'), 'HTTP error response must redact sk-or-* tokens');
    assert.ok(!serializedLogs.includes(secretKey), 'Structured logs must redact configured apiKey');
    assert.ok(!serializedLogs.includes('sk-or-v1-another-secret'), 'Structured logs must redact sk-or-* tokens');
    assert.ok(!serializedLogs.includes('inference-worker'), 'Structured logs must not dump full telemetry payload');
  } finally {
    gw.close();
    mockOpenRouter.close();
  }
});
