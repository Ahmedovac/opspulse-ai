import crypto from 'node:crypto';
import {
  SERVICES,
  TOPOLOGY_EDGES,
  evaluateServiceMetricsAt,
  filterServices,
  normalizeMetricKey,
} from './dataGenerator.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 1024 * 1024; // 1 MiB safety limit for incoming WS messages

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

function encodeWsFrame(opcode, payloadBuffer) {
  const payload = Buffer.isBuffer(payloadBuffer) ? payloadBuffer : Buffer.from(String(payloadBuffer), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeWsFrames(buffer) {
  const frames = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const firstByte = buffer[offset];
    const secondByte = buffer[offset + 1];
    const opcode = firstByte & 0x0f;
    const masked = (secondByte & 0x80) !== 0;
    let payloadLen = secondByte & 0x7f;
    let cursor = offset + 2;

    if (payloadLen === 126) {
      if (cursor + 2 > buffer.length) {
        break;
      }
      payloadLen = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (payloadLen === 127) {
      if (cursor + 8 > buffer.length) {
        break;
      }
      const bigLen = buffer.readBigUInt64BE(cursor);
      if (bigLen > BigInt(MAX_FRAME_BYTES)) {
        throw new Error('WebSocket frame exceeds maximum allowed size');
      }
      payloadLen = Number(bigLen);
      cursor += 8;
    }

    if (payloadLen > MAX_FRAME_BYTES) {
      throw new Error('WebSocket frame exceeds maximum allowed size');
    }

    const maskBytes = masked ? 4 : 0;
    if (cursor + maskBytes + payloadLen > buffer.length) {
      break;
    }

    let maskKey = null;
    if (masked) {
      maskKey = buffer.subarray(cursor, cursor + 4);
      cursor += 4;
    }

    const rawPayload = buffer.subarray(cursor, cursor + payloadLen);
    const payload = Buffer.allocUnsafe(payloadLen);
    if (maskKey) {
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = rawPayload[i] ^ maskKey[i % 4];
      }
    } else {
      rawPayload.copy(payload);
    }

    frames.push({ opcode, payload });
    offset = cursor + payloadLen;
  }

  return { frames, remaining: buffer.subarray(offset) };
}

function clampInterval(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) {
    return 1000;
  }
  return Math.max(250, Math.min(10000, Math.round(num)));
}

function classifyLiveStatus(metrics) {
  if (
    metrics.error_rate >= 3.0 ||
    metrics.cpu_usage >= 90 ||
    metrics.memory_usage >= 92 ||
    metrics.api_latency >= 300
  ) {
    return 'critical';
  }
  if (
    metrics.error_rate >= 1.5 ||
    metrics.cpu_usage >= 75 ||
    metrics.memory_usage >= 80 ||
    metrics.api_latency >= 190
  ) {
    return 'degraded';
  }
  return 'healthy';
}

function round(val, decimals = 2) {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

/**
 * Attaches an RFC 6455 WebSocket server on `/ws/telemetry` to an existing Node HTTP server.
 * Zero external dependencies — supports bidirectional subscribe, inject_spike, clear_spikes, and ping/pong.
 */
export function attachWebSocketServer(
  httpServer,
  {
    apiKey = process.env.OPSPULSE_API_KEY || 'local-development-placeholder',
    requireKey = process.env.OPSPULSE_WS_REQUIRE_KEY === 'true',
  } = {}
) {
  const validKeys = String(apiKey)
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  const clients = new Set();
  const activeSpikes = new Map(); // serviceName -> { service, metric, expiresAt, boost }

  const pruneSpikes = (nowMs) => {
    for (const [svc, spike] of activeSpikes.entries()) {
      if (spike.expiresAt <= nowMs) {
        activeSpikes.delete(svc);
      }
    }
  };

  const buildTickPayload = (client) => {
    const nowMs = Date.now();
    pruneSpikes(nowMs);
    client.seq += 1;

    const targetServices = filterServices(client.service);
    const serviceSnapshotMap = new Map();

    const allServices = SERVICES.map((svc) => {
      const base = evaluateServiceMetricsAt(nowMs, svc);
      const spike = activeSpikes.get(svc.name);
      const cpu = spike
        ? round(Math.min(99.5, base.cpu_usage + spike.boost.cpu_usage), 2)
        : base.cpu_usage;
      const memory = spike
        ? round(Math.min(99.0, base.memory_usage + spike.boost.memory_usage), 2)
        : base.memory_usage;
      const latency = spike
        ? round(Math.min(980, base.api_latency + spike.boost.api_latency), 2)
        : base.api_latency;
      const errorRate = spike
        ? round(Math.min(25, base.error_rate + spike.boost.error_rate), 3)
        : base.error_rate;
      const throughput = spike
        ? round(base.request_throughput + spike.boost.request_throughput, 1)
        : base.request_throughput;

      const status = classifyLiveStatus({
        cpu_usage: cpu,
        memory_usage: memory,
        api_latency: latency,
        error_rate: errorRate,
      });

      const entry = {
        service: svc.name,
        region: svc.region,
        status,
        cpu_usage: cpu,
        memory_usage: memory,
        api_latency: latency,
        error_rate: errorRate,
        request_throughput: throughput,
        spiked: Boolean(spike),
      };
      serviceSnapshotMap.set(svc.name, entry);
      return entry;
    });

    const filtered =
      client.service === 'all' || !client.service
        ? allServices
        : allServices.filter((s) => targetServices.some((t) => t.name === s.service));

    const clusterPool = filtered.length > 0 ? filtered : allServices;
    const avgOf = (getter, decimals = 2) => {
      const sum = clusterPool.reduce((acc, item) => acc + getter(item), 0);
      return round(sum / clusterPool.length, decimals);
    };
    const sumOf = (getter, decimals = 1) => {
      const sum = clusterPool.reduce((acc, item) => acc + getter(item), 0);
      return round(sum, decimals);
    };

    const cluster = {
      cpu_usage: avgOf((s) => s.cpu_usage, 2),
      memory_usage: avgOf((s) => s.memory_usage, 2),
      api_latency: avgOf((s) => s.api_latency, 2),
      error_rate: avgOf((s) => s.error_rate, 3),
      request_throughput: sumOf((s) => s.request_throughput, 1),
    };

    if (client.metric && client.metric !== 'all') {
      const normalized = normalizeMetricKey(client.metric);
      if (cluster[normalized] !== undefined) {
        cluster.focusedMetric = normalized;
        cluster.focusedValue = cluster[normalized];
      }
    }

    const topologyEdges = TOPOLOGY_EDGES.map((edge) => {
      const targetNode = serviceSnapshotMap.get(edge.target);
      return {
        source: edge.source,
        target: edge.target,
        rps: targetNode ? round(targetNode.request_throughput * edge.weight, 1) : 0,
        latencyMs: targetNode ? targetNode.api_latency : 0,
        errorRatePct: targetNode ? targetNode.error_rate : 0,
        status: targetNode ? targetNode.status : 'healthy',
      };
    });

    const criticalSvcs = allServices.filter((s) => s.status === 'critical');
    const degradedSvcs = allServices.filter((s) => s.status === 'degraded');
    let alert = null;
    if (criticalSvcs.length > 0) {
      alert = {
        severity: 'critical',
        message: `Critical anomaly on ${criticalSvcs.map((s) => s.service).join(', ')} (CPU ${criticalSvcs[0].cpu_usage}%, err ${criticalSvcs[0].error_rate}%)`,
      };
    } else if (degradedSvcs.length > 0) {
      alert = {
        severity: 'warning',
        message: `Elevated pressure on ${degradedSvcs.map((s) => s.service).join(', ')}`,
      };
    }

    return {
      type: 'telemetry_tick',
      seq: client.seq,
      timestamp: new Date(nowMs).toISOString(),
      timestampMs: nowMs,
      service: client.service,
      metric: client.metric,
      intervalMs: client.intervalMs,
      cluster,
      services: allServices,
      topologyEdges,
      activeSpikes: Array.from(activeSpikes.values()).map((sp) => ({
        service: sp.service,
        metric: sp.metric,
        remainingMs: Math.max(0, sp.expiresAt - nowMs),
      })),
      alert,
    };
  };

  const sendJson = (client, obj) => {
    if (client.closed || client.socket.destroyed || !client.socket.writable) {
      return;
    }
    try {
      client.socket.write(encodeWsFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8')));
    } catch {
      cleanupClient(client);
    }
  };

  const broadcastJson = (obj) => {
    for (const c of clients) {
      sendJson(c, obj);
    }
  };

  const startClientTimer = (client) => {
    if (client.timer) {
      clearInterval(client.timer);
    }
    client.timer = setInterval(() => {
      sendJson(client, buildTickPayload(client));
    }, client.intervalMs);
    if (typeof client.timer.unref === 'function') {
      client.timer.unref();
    }
  };

  const cleanupClient = (client) => {
    if (client.closed) {
      return;
    }
    client.closed = true;
    if (client.timer) {
      clearInterval(client.timer);
      client.timer = null;
    }
    clients.delete(client);
    if (!client.socket.destroyed) {
      client.socket.destroy();
    }
  };

  const handleClientMessage = (client, text) => {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      sendJson(client, { type: 'error', error: 'invalid_json', message: 'WebSocket payload must be valid JSON.' });
      return;
    }

    if (!msg || typeof msg !== 'object') {
      return;
    }

    if (msg.type === 'ping') {
      sendJson(client, { type: 'pong', timestamp: new Date().toISOString() });
      return;
    }

    if (msg.type === 'subscribe') {
      if (typeof msg.service === 'string' && msg.service.trim()) {
        client.service = msg.service.trim();
      }
      if (typeof msg.metric === 'string' && msg.metric.trim()) {
        client.metric = msg.metric.trim();
      }
      if (msg.intervalMs !== undefined) {
        client.intervalMs = clampInterval(msg.intervalMs);
        startClientTimer(client);
      }
      sendJson(client, {
        type: 'subscribed',
        service: client.service,
        metric: client.metric,
        intervalMs: client.intervalMs,
      });
      sendJson(client, buildTickPayload(client));
      return;
    }

    if (msg.type === 'inject_spike') {
      const targetService =
        typeof msg.service === 'string' && SERVICES.some((s) => s.name === msg.service)
          ? msg.service
          : 'inference-worker';
      const targetMetric = typeof msg.metric === 'string' && msg.metric.trim() ? msg.metric.trim() : 'all';
      const durationMs = Math.max(3000, Math.min(60000, Number(msg.durationMs) || 15000));
      const nowMs = Date.now();

      const boost = {
        cpu_usage: 28,
        memory_usage: 16,
        api_latency: 220,
        error_rate: 3.8,
        request_throughput: 340,
      };
      activeSpikes.set(targetService, {
        service: targetService,
        metric: targetMetric,
        expiresAt: nowMs + durationMs,
        boost,
      });

      broadcastJson({
        type: 'spike_injected',
        service: targetService,
        metric: targetMetric,
        durationMs,
        timestamp: new Date(nowMs).toISOString(),
      });
      for (const c of clients) {
        sendJson(c, buildTickPayload(c));
      }
      return;
    }

    if (msg.type === 'clear_spikes') {
      activeSpikes.clear();
      broadcastJson({
        type: 'spikes_cleared',
        timestamp: new Date().toISOString(),
      });
      for (const c of clients) {
        sendJson(c, buildTickPayload(c));
      }
    }
  };

  httpServer.on('upgrade', (req, socket) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    if (reqUrl.pathname !== '/ws/telemetry') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    if (requireKey) {
      const queryKey = reqUrl.searchParams.get('apiKey') || '';
      const headerKey =
        typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
      const provided = queryKey || headerKey;
      const ok = validKeys.some((expected) => constantTimeMatch(provided, expected));
      if (!ok) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    const wsKey = req.headers['sec-websocket-key'];
    if (typeof wsKey !== 'string' || !wsKey.trim()) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(wsKey.trim() + WS_GUID)
      .digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${acceptKey}`,
        '\r\n',
      ].join('\r\n')
    );

    const client = {
      socket,
      service: reqUrl.searchParams.get('service') || 'all',
      metric: reqUrl.searchParams.get('metric') || 'all',
      intervalMs: clampInterval(reqUrl.searchParams.get('intervalMs')),
      seq: 0,
      closed: false,
      timer: null,
      buffer: Buffer.alloc(0),
    };

    clients.add(client);

    socket.on('data', (chunk) => {
      if (client.closed) {
        return;
      }
      client.buffer = Buffer.concat([client.buffer, chunk]);
      let decoded;
      try {
        decoded = decodeWsFrames(client.buffer);
      } catch {
        cleanupClient(client);
        return;
      }
      client.buffer = decoded.remaining;

      for (const frame of decoded.frames) {
        if (frame.opcode === 0x8) {
          // Close frame
          if (!socket.destroyed && socket.writable) {
            socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
          }
          cleanupClient(client);
          return;
        }
        if (frame.opcode === 0x9) {
          // Ping -> Pong
          if (!socket.destroyed && socket.writable) {
            socket.write(encodeWsFrame(0xA, frame.payload));
          }
          continue;
        }
        if (frame.opcode === 0x1) {
          handleClientMessage(client, frame.payload.toString('utf8'));
        }
      }
    });

    socket.on('close', () => cleanupClient(client));
    socket.on('error', () => cleanupClient(client));

    // Send immediate initial tick and start periodic push
    sendJson(client, buildTickPayload(client));
    startClientTimer(client);
  });

  const closeAll = () => {
    for (const c of Array.from(clients)) {
      if (!c.socket.destroyed && c.socket.writable) {
        try {
          c.socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
        } catch {
          // ignore
        }
      }
      cleanupClient(c);
    }
  };

  httpServer.on('close', closeAll);

  return {
    closeAll,
    getClientCount: () => clients.size,
  };
}
