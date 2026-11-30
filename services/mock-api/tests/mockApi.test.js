import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockApiServer } from '../src/server.js';
import { generateTimeSeries, generateIncidents, generateServicesHealth } from '../src/dataGenerator.js';

const TEST_KEY = 'test-secret-key';

async function startTestServer(options = {}) {
  const server = createMockApiServer({ apiKey: TEST_KEY, ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    server,
    port: addr.port,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    wsUrl: `ws://127.0.0.1:${addr.port}/ws/telemetry`,
  };
}

test('data generator is strictly deterministic for identical inputs', () => {
  const params = {
    from: '2026-11-10T10:00:00.000Z',
    to: '2026-11-10T13:00:00.000Z',
    intervalMs: 300000,
    metric: 'all',
    service: 'all',
  };
  const run1 = generateTimeSeries(params);
  const run2 = generateTimeSeries(params);
  assert.deepEqual(run1, run2);
  assert.ok(run1.datapoints.length > 0);

  const inc1 = generateIncidents(params);
  const inc2 = generateIncidents(params);
  assert.deepEqual(inc1, inc2);
  assert.ok(inc1.incidents.length >= 2);

  const svc1 = generateServicesHealth({ at: params.to });
  const svc2 = generateServicesHealth({ at: params.to });
  assert.deepEqual(svc1, svc2);
  assert.equal(svc1.services.length, 5);
});

test('GET /health succeeds without authentication while /api/v1/* enforces API key', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const publicHealth = await fetch(`${baseUrl}/health`);
    assert.equal(publicHealth.status, 200);
    const publicJson = await publicHealth.json();
    assert.equal(publicJson.status, 'ok');

    const unauth = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(unauth.status, 401);

    const wrongKey = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { 'X-API-Key': 'wrong-key' },
    });
    assert.equal(wrongKey.status, 401);

    const validKey = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { 'X-API-Key': TEST_KEY },
    });
    assert.equal(validKey.status, 200);
    const validJson = await validKey.json();
    assert.equal(validJson.authenticated, true);
  } finally {
    server.close();
  }
});

test('JSON and CSV endpoints return expected telemetry structures', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const query = 'from=2026-11-10T10:00:00.000Z&to=2026-11-10T12:00:00.000Z&intervalMs=600000';

    const tsJsonRes = await fetch(`${baseUrl}/api/v1/metrics/timeseries?${query}&metric=cpu_usage`, {
      headers: { Authorization: `Bearer ${TEST_KEY}` },
    });
    assert.equal(tsJsonRes.status, 200);
    const tsJson = await tsJsonRes.json();
    assert.equal(tsJson.metric, 'cpu_usage');
    assert.ok(tsJson.datapoints.length > 0);
    assert.equal(typeof tsJson.datapoints[0].value, 'number');

    const tsCsvRes = await fetch(`${baseUrl}/api/v1/timeseries.csv?${query}&metric=api_latency`, {
      headers: { 'X-API-Key': TEST_KEY },
    });
    assert.equal(tsCsvRes.status, 200);
    assert.match(tsCsvRes.headers.get('content-type'), /text\/csv/);
    const csvText = await tsCsvRes.text();
    const lines = csvText.trim().split('\n');
    assert.equal(lines[0], 'timestamp,service,metric,value,unit');
    assert.ok(lines.length > 2);

    const incCsvRes = await fetch(`${baseUrl}/api/v1/incidents.csv?${query}`, {
      headers: { 'X-API-Key': TEST_KEY },
    });
    assert.equal(incCsvRes.status, 200);
    const incCsv = await incCsvRes.text();
    assert.ok(incCsv.startsWith('id,timestamp,resolved_at,severity,status,service,title'));

    const overviewRes = await fetch(`${baseUrl}/api/v1/metrics/overview?${query}`, {
      headers: { 'X-API-Key': TEST_KEY },
    });
    assert.equal(overviewRes.status, 200);
    const overview = await overviewRes.json();
    assert.equal(overview.total_services, 5);
    assert.equal(typeof overview.health_score, 'number');

    const badMetricRes = await fetch(`${baseUrl}/api/v1/metrics/timeseries?metric=nonexistent`, {
      headers: { 'X-API-Key': TEST_KEY },
    });
    assert.equal(badMetricRes.status, 400);
  } finally {
    server.close();
  }
});

test('supports server-side aggregations (moving_avg, ema, delta), severity filtering, and /api/v1/topology', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const query = 'from=2026-11-10T10:00:00.000Z&to=2026-11-10T12:00:00.000Z&intervalMs=600000&metric=cpu_usage';

    const rawRes = await fetch(`${baseUrl}/api/v1/metrics/timeseries?${query}&aggregation=none`, {
      headers: { 'X-API-Key': TEST_KEY },
    });
    const rawJson = await rawRes.json();

    const emaRes = await fetch(`${baseUrl}/api/v1/metrics/timeseries?${query}&aggregation=ema&window=4`, {
      headers: { 'X-API-Key': TEST_KEY },
    });
    assert.equal(emaRes.status, 200);
    const emaJson = await emaRes.json();
    assert.equal(emaJson.aggregation, 'ema');
    assert.equal(emaJson.datapoints.length, rawJson.datapoints.length);
    assert.equal(emaJson.datapoints[0].value, rawJson.datapoints[0].value);

    const deltaRes = await fetch(`${baseUrl}/api/v1/metrics/timeseries?${query}&aggregation=delta`, {
      headers: { 'X-API-Key': TEST_KEY },
    });
    const deltaJson = await deltaRes.json();
    assert.equal(deltaJson.datapoints[0].value, 0);

    const critIncRes = await fetch(`${baseUrl}/api/v1/incidents?from=2026-11-10T06:00:00.000Z&to=2026-11-10T14:00:00.000Z&severity=critical`, {
      headers: { 'X-API-Key': TEST_KEY },
    });
    assert.equal(critIncRes.status, 200);
    const critInc = await critIncRes.json();
    assert.ok(critInc.incidents.length >= 1);
    assert.ok(critInc.incidents.every((inc) => inc.severity === 'critical'));

    const topoRes = await fetch(`${baseUrl}/api/v1/topology`, {
      headers: { 'X-API-Key': TEST_KEY },
    });
    assert.equal(topoRes.status, 200);
    const topo = await topoRes.json();
    assert.equal(topo.nodes.length, 5);
    assert.equal(topo.edges.length, 4);
  } finally {
    server.close();
  }
});

test('RFC 6455 WebSocket streams telemetry ticks, supports subscribe/inject_spike/ping, and enforces optional auth', async () => {
  const { server, wsUrl } = await startTestServer();
  try {
    const messages = [];
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`${wsUrl}?intervalMs=250&service=all`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('Timed out waiting for WebSocket telemetry flow'));
      }, 5000);

      ws.addEventListener('message', (event) => {
        const msg = JSON.parse(String(event.data));
        messages.push(msg);

        if (msg.type === 'telemetry_tick' && messages.filter((m) => m.type === 'telemetry_tick').length === 1) {
          assert.ok(msg.cluster && typeof msg.cluster.cpu_usage === 'number');
          assert.equal(msg.services.length, 5);
          assert.equal(msg.topologyEdges.length, 4);
          ws.send(JSON.stringify({ type: 'ping' }));
          ws.send(JSON.stringify({ type: 'subscribe', service: 'inference-worker', metric: 'cpu_usage' }));
          ws.send(JSON.stringify({ type: 'inject_spike', service: 'inference-worker', durationMs: 5000 }));
        }

        const hasPong = messages.some((m) => m.type === 'pong');
        const hasSub = messages.some((m) => m.type === 'subscribed' && m.service === 'inference-worker');
        const spikedTick = messages.find(
          (m) => m.type === 'telemetry_tick' && m.activeSpikes?.some((s) => s.service === 'inference-worker')
        );
        if (hasPong && hasSub && spikedTick) {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      });

      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    assert.ok(messages.some((m) => m.type === 'spike_injected' && m.service === 'inference-worker'));
  } finally {
    server.close();
  }

  // Verify optional WebSocket key enforcement
  const secured = await startTestServer({ requireWsKey: true });
  try {
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(secured.wsUrl);
          ws.addEventListener('open', () => {
            ws.close();
            resolve();
          });
          ws.addEventListener('error', reject);
        })
    );

    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`${secured.wsUrl}?apiKey=${TEST_KEY}`);
      ws.addEventListener('message', (event) => {
        const msg = JSON.parse(String(event.data));
        if (msg.type === 'telemetry_tick') {
          ws.close();
          resolve();
        }
      });
      ws.addEventListener('error', reject);
    });
  } finally {
    secured.server.close();
  }
});
