#!/usr/bin/env node
/**
 * End-to-end runtime verification against the running Docker Compose stack.
 * Checks all 4 Grafana plugins, datasource health, JSON/CSV/aggregation/severity queries,
 * live RFC 6455 WebSocket streaming + chaos spike injection, TestData DB, and AI Gateway proxy.
 */
import assert from 'node:assert/strict';

const GRAFANA_URL = process.env.GRAFANA_URL || 'http://localhost:3000';
const GRAFANA_USER = process.env.GF_SECURITY_ADMIN_USER || 'admin';
const GRAFANA_PASS = process.env.GF_SECURITY_ADMIN_PASSWORD || 'opspulse-local-admin';
const MOCK_API_URL = process.env.MOCK_API_URL || 'http://localhost:4000';
const MOCK_WS_URL = process.env.MOCK_WS_URL || 'ws://localhost:4000/ws/telemetry';
const AI_GW_URL = process.env.AI_GW_URL || 'http://localhost:4001';

const AUTH_HEADER = 'Basic ' + Buffer.from(`${GRAFANA_USER}:${GRAFANA_PASS}`).toString('base64');

async function requestJson(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON
  }
  return { status: res.status, ok: res.ok, json, text };
}

async function verifyWebSocketStream() {
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${MOCK_WS_URL}?intervalMs=300&service=all`);
    let gotTick = false;
    let gotSpike = false;
    const timeout = setTimeout(() => {
      ws.close();
      reject(new Error('WebSocket verification timed out'));
    }, 6000);

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.type === 'telemetry_tick' && !gotTick) {
        gotTick = true;
        assert.ok(msg.cluster && typeof msg.cluster.cpu_usage === 'number');
        assert.equal(msg.services.length, 5);
        assert.equal(msg.topologyEdges.length, 4);
        ws.send(JSON.stringify({ type: 'inject_spike', service: 'inference-worker', durationMs: 4000 }));
      }
      if (msg.type === 'spike_injected') {
        gotSpike = true;
      }
      if (gotTick && gotSpike) {
        clearTimeout(timeout);
        ws.close();
        resolve();
      }
    });
    ws.addEventListener('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

async function run() {
  console.log('1. Checking Mock API, WebSocket & AI Gateway health endpoints...');
  const mockHealth = await requestJson(`${MOCK_API_URL}/health`);
  assert.equal(mockHealth.status, 200, `Mock API /health failed: ${mockHealth.text}`);
  assert.equal(mockHealth.json.status, 'ok');
  assert.equal(mockHealth.json.wsEndpoint, '/ws/telemetry');

  await verifyWebSocketStream();
  console.log('   WebSocket live tick + chaos spike injection verified.');

  const gwHealth = await requestJson(`${AI_GW_URL}/health`);
  assert.equal(gwHealth.status, 200, `AI Gateway /health failed: ${gwHealth.text}`);
  assert.equal(gwHealth.json.status, 'ok');
  assert.equal(gwHealth.json.model, 'openrouter/free', `Expected default openrouter/free model, got ${gwHealth.text}`);
  assert.equal(gwHealth.json.modelAllowed, true, `Expected modelAllowed=true, got ${gwHealth.text}`);
  assert.equal(gwHealth.json.freeOnlyEnforced, true, `Expected freeOnlyEnforced=true, got ${gwHealth.text}`);
  assert.equal(gwHealth.json.paidFallbacksAllowed, false, `Expected paidFallbacksAllowed=false, got ${gwHealth.text}`);

  console.log('2. Checking Grafana registration & zero errors for all 4 plugins...');
  const pluginErrors = await requestJson(`${GRAFANA_URL}/api/plugins/errors`, {
    headers: { Authorization: AUTH_HEADER },
  });
  assert.equal(pluginErrors.status, 200);
  assert.deepEqual(pluginErrors.json, [], `Grafana reported plugin errors: ${pluginErrors.text}`);

  const pluginList = await requestJson(`${GRAFANA_URL}/api/plugins`, {
    headers: { Authorization: AUTH_HEADER },
  });
  assert.equal(pluginList.status, 200);
  for (const pluginId of [
    'ahmedovac-opspulse-datasource',
    'ahmedovac-opspulseai-panel',
    'ahmedovac-opspulse-live-panel',
    'ahmedovac-opspulse-causal-panel',
  ]) {
    const found = pluginList.json.find((p) => p.id === pluginId);
    assert.ok(found, `Plugin ${pluginId} not registered`);
    assert.equal(found.enabled, true, `Plugin ${pluginId} is not enabled`);
  }

  console.log('3. Checking provisioned OpsPulse & TestData DB datasources...');
  const dsHealth = await requestJson(`${GRAFANA_URL}/api/datasources/uid/opspulse-ds/health`, {
    headers: { Authorization: AUTH_HEADER },
  });
  assert.equal(dsHealth.status, 200, `Datasource health check failed: ${dsHealth.text}`);
  assert.equal(dsHealth.json.status, 'OK', `Unexpected datasource health: ${dsHealth.text}`);

  const testdataMeta = await requestJson(`${GRAFANA_URL}/api/datasources/uid/trlxrdZVk`, {
    headers: { Authorization: AUTH_HEADER },
  });
  assert.equal(testdataMeta.status, 200, `Provisioned TestData DB datasource missing: ${testdataMeta.text}`);

  console.log('4. Executing live Grafana /api/ds/query (JSON, CSV, EMA aggregation, severity filter, TestData DB)...');
  const queryRes = await requestJson(`${GRAFANA_URL}/api/ds/query`, {
    method: 'POST',
    headers: {
      Authorization: AUTH_HEADER,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'now-6h',
      to: 'now',
      queries: [
        {
          refId: 'A',
          datasource: { uid: 'opspulse-ds', type: 'ahmedovac-opspulse-datasource' },
          queryMode: 'timeseries',
          metric: 'all',
          service: 'all',
          format: 'json',
          resultFormat: 'time_series',
          aggregation: 'ema',
          smoothingWindow: 5,
          intervalMs: 300000,
          maxDataPoints: 100,
        },
        {
          refId: 'B',
          datasource: { uid: 'opspulse-ds', type: 'ahmedovac-opspulse-datasource' },
          queryMode: 'timeseries',
          metric: 'cpu_usage',
          service: 'api-gateway',
          format: 'csv',
          resultFormat: 'time_series',
          intervalMs: 300000,
          maxDataPoints: 100,
        },
        {
          refId: 'C',
          datasource: { uid: 'opspulse-ds', type: 'ahmedovac-opspulse-datasource' },
          queryMode: 'services',
          service: 'all',
          format: 'json',
        },
        {
          refId: 'D',
          datasource: { uid: 'opspulse-ds', type: 'ahmedovac-opspulse-datasource' },
          queryMode: 'incidents',
          service: 'all',
          format: 'csv',
          severity: 'critical',
          limit: 20,
        },
        {
          refId: 'E',
          datasource: { uid: 'opspulse-ds', type: 'ahmedovac-opspulse-datasource' },
          queryMode: 'overview',
          service: 'all',
          format: 'json',
        },
        {
          refId: 'F',
          datasource: { uid: 'trlxrdZVk', type: 'testdata' },
          scenarioId: 'random_walk',
          intervalMs: 300000,
          maxDataPoints: 50,
        },
      ],
    }),
  });
  assert.equal(queryRes.status, 200, `Grafana /api/ds/query failed: ${queryRes.text}`);

  const results = queryRes.json.results;
  assert.ok(results.A?.frames?.length >= 5, 'Expected >= 5 timeseries frames for refId A');
  assert.ok(results.B?.frames?.length === 1, 'Expected 1 CSV timeseries frame for refId B');
  assert.ok(results.C?.frames?.[0]?.data?.values?.[0]?.length === 5, 'Expected 5 services in refId C');
  assert.ok(results.D?.frames?.[0]?.data?.values?.[0]?.length >= 1, 'Expected critical incidents in refId D CSV');
  assert.ok(results.E?.frames?.[0]?.data?.values?.[0]?.length === 1, 'Expected overview row in refId E');
  assert.ok(results.F?.frames?.[0]?.data?.values?.[0]?.length >= 10, 'Expected TestData DB points in refId F');

  console.log('5. Verifying Grafana Go backend resource proxy -> AI Gateway...');
  const proxyHealth = await requestJson(
    `${GRAFANA_URL}/api/datasources/uid/opspulse-ds/resources/ai/health`,
    { headers: { Authorization: AUTH_HEADER } }
  );
  assert.equal(proxyHealth.status, 200, `Resource proxy ai/health failed: ${proxyHealth.text}`);
  assert.equal(proxyHealth.json.status, 'ok');

  const proxyInvalid = await requestJson(
    `${GRAFANA_URL}/api/datasources/uid/opspulse-ds/resources/ai/analyze`,
    {
      method: 'POST',
      headers: {
        Authorization: AUTH_HEADER,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ kpis: {}, series: [] }),
    }
  );
  assert.equal(proxyInvalid.status, 400, `Expected 400 validation error for empty payload, got ${proxyInvalid.status}`);

  const proxyAnalyzeProbe = await requestJson(
    `${GRAFANA_URL}/api/datasources/uid/opspulse-ds/resources/ai/analyze`,
    {
      method: 'POST',
      headers: {
        Authorization: AUTH_HEADER,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        timeRange: { from: '2026-11-10T10:00:00Z', to: '2026-11-10T12:00:00Z' },
        kpis: { cpu_usage: 82.5, error_rate: 2.8 },
        thresholds: { cpuWarning: 75, memoryWarning: 80, errorRateWarning: 2.0 },
      }),
    }
  );
  if (gwHealth.json.openrouterConfigured) {
    assert.equal(proxyAnalyzeProbe.status, 200, `Expected 200 from configured OpenRouter gateway, got ${proxyAnalyzeProbe.text}`);
    assert.equal(proxyAnalyzeProbe.json?.meta?.isRealLlm, true);
    assert.ok(proxyAnalyzeProbe.json?.analysis?.incidentSummary, 'Expected incidentSummary in AI response');
  } else {
    assert.equal(proxyAnalyzeProbe.status, 503, `Expected honest 503 when OPENROUTER_API_KEY is unset, got ${proxyAnalyzeProbe.status}`);
    assert.equal(proxyAnalyzeProbe.json?.error, 'ai_not_configured');
    assert.equal(proxyAnalyzeProbe.json?.fallbackAvailable, true);

    const proxyFallbackProbe = await requestJson(
      `${GRAFANA_URL}/api/datasources/uid/opspulse-ds/resources/ai/analyze`,
      {
        method: 'POST',
        headers: {
          Authorization: AUTH_HEADER,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          timeRange: { from: '2026-11-10T10:00:00Z', to: '2026-11-10T12:00:00Z' },
          kpis: { cpu_usage: 82.5, error_rate: 2.8 },
          thresholds: { cpuWarning: 75, memoryWarning: 80, errorRateWarning: 2.0 },
          demoFallback: true,
        }),
      }
    );
    assert.equal(proxyFallbackProbe.status, 200, `Expected 200 from fallback demo probe, got ${proxyFallbackProbe.text}`);
    assert.equal(proxyFallbackProbe.json?.meta?.isRealLlm, false);
    assert.equal(proxyFallbackProbe.json?.meta?.fallbackUsed, true);
    assert.equal(proxyFallbackProbe.json?.meta?.provider, 'local-statistical-fallback');
  }

  console.log('6. Checking provisioned 8-panel OpsPulse dashboard...');
  const dash = await requestJson(`${GRAFANA_URL}/api/dashboards/uid/a538aeff-5a8a-42a5-901c-938d896fdd6f`, {
    headers: { Authorization: AUTH_HEADER },
  });
  assert.equal(dash.status, 200, `Provisioned dashboard not found: ${dash.text}`);
  assert.equal(dash.json.dashboard.panels.length, 8);

  console.log('ALL RUNTIME CHECKS PASSED!');
}

run().catch((err) => {
  console.error('RUNTIME VERIFICATION FAILED:', err);
  process.exit(1);
});
