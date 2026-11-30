/**
 * Deterministic telemetry and incident generator for OpsPulse Mock REST API.
 * All outputs are strictly pure functions of (from, to, intervalMs, service, metric)
 * so repeated demonstrations and automated tests yield reproducible results.
 */

export const SERVICES = [
  {
    name: 'api-gateway',
    region: 'us-east-1',
    baseCpu: 46,
    baseMemory: 61,
    baseLatency: 68,
    baseErrorRate: 0.42,
    baseThroughput: 1450,
    baseUptime: 99.98,
  },
  {
    name: 'auth-service',
    region: 'us-east-1',
    baseCpu: 38,
    baseMemory: 53,
    baseLatency: 54,
    baseErrorRate: 0.28,
    baseThroughput: 980,
    baseUptime: 99.99,
  },
  {
    name: 'billing-core',
    region: 'eu-west-1',
    baseCpu: 51,
    baseMemory: 67,
    baseLatency: 92,
    baseErrorRate: 0.62,
    baseThroughput: 610,
    baseUptime: 99.95,
  },
  {
    name: 'telemetry-ingestor',
    region: 'us-west-2',
    baseCpu: 63,
    baseMemory: 72,
    baseLatency: 108,
    baseErrorRate: 0.85,
    baseThroughput: 2120,
    baseUptime: 99.94,
  },
  {
    name: 'inference-worker',
    region: 'us-east-1',
    baseCpu: 68,
    baseMemory: 76,
    baseLatency: 175,
    baseErrorRate: 1.15,
    baseThroughput: 420,
    baseUptime: 99.91,
  },
];

export const TOPOLOGY_EDGES = [
  { source: 'api-gateway', target: 'auth-service', weight: 0.72 },
  { source: 'api-gateway', target: 'billing-core', weight: 0.45 },
  { source: 'api-gateway', target: 'telemetry-ingestor', weight: 0.85 },
  { source: 'telemetry-ingestor', target: 'inference-worker', weight: 0.62 },
];

export const METRIC_DEFINITIONS = {
  cpu_usage: { key: 'cpu_usage', label: 'CPU Utilization', unit: 'percent' },
  memory_usage: { key: 'memory_usage', label: 'Memory Utilization', unit: 'percent' },
  api_latency: { key: 'api_latency', label: 'API Latency (p95)', unit: 'ms' },
  error_rate: { key: 'error_rate', label: 'Error Rate', unit: 'percent' },
  request_throughput: { key: 'request_throughput', label: 'Request Throughput', unit: 'reqps' },
};

const CYCLE_MS = 45 * 60 * 1000; // 45-minute deterministic cycle

function hashString(input) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function round(value, decimals = 2) {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Evaluates whether a deterministic incident window is active at timestamp `tsMs`
 * for a given service. Returns bump offsets for each metric.
 */
function getAnomalyImpulse(tsMs, serviceName) {
  const cycleIndex = Math.floor(tsMs / CYCLE_MS);
  const offsetInCycleMs = tsMs - cycleIndex * CYCLE_MS;
  const offsetMin = offsetInCycleMs / 60000;
  const variant = ((cycleIndex % 3) + 3) % 3;

  // Window A: minutes 10..18
  if (offsetMin >= 10 && offsetMin <= 18) {
    const progress = (offsetMin - 10) / 8;
    const bell = Math.sin(progress * Math.PI); // 0 -> 1 -> 0 smooth bell curve

    if (variant === 0 && (serviceName === 'inference-worker' || serviceName === 'api-gateway')) {
      return {
        cpu: 24 * bell,
        memory: 15 * bell,
        latency: 175 * bell,
        errorRate: 3.4 * bell,
        throughput: serviceName === 'api-gateway' ? 520 * bell : 180 * bell,
      };
    }
    if (variant === 1 && (serviceName === 'telemetry-ingestor' || serviceName === 'billing-core')) {
      return {
        cpu: 21 * bell,
        memory: 17 * bell,
        latency: 145 * bell,
        errorRate: 2.7 * bell,
        throughput: 460 * bell,
      };
    }
    if (variant === 2 && (serviceName === 'auth-service' || serviceName === 'api-gateway')) {
      return {
        cpu: 18 * bell,
        memory: 11 * bell,
        latency: 210 * bell,
        errorRate: 4.1 * bell,
        throughput: 310 * bell,
      };
    }
  }

  // Window B: minutes 31..37 (minor secondary latency/memory pressure)
  if (offsetMin >= 31 && offsetMin <= 37) {
    const progress = (offsetMin - 31) / 6;
    const bell = Math.sin(progress * Math.PI);
    const targetService = SERVICES[cycleIndex % SERVICES.length].name;
    if (serviceName === targetService) {
      return {
        cpu: 13 * bell,
        memory: 9 * bell,
        latency: 95 * bell,
        errorRate: 1.6 * bell,
        throughput: 220 * bell,
      };
    }
  }

  return { cpu: 0, memory: 0, latency: 0, errorRate: 0, throughput: 0 };
}

/**
 * Generates deterministic metrics for one service at a specific epoch millisecond timestamp.
 */
export function evaluateServiceMetricsAt(tsMs, serviceCfg) {
  const phase = hashString(serviceCfg.name) * Math.PI * 2;
  const slowWave = Math.sin(tsMs / (19 * 60 * 1000) + phase);
  const mediumWave = Math.cos(tsMs / (7 * 60 * 1000) + phase * 1.7);
  const microRipple = Math.sin(tsMs / (97 * 1000) + phase * 3.1);

  const impulse = getAnomalyImpulse(tsMs, serviceCfg.name);

  const cpu = clamp(
    serviceCfg.baseCpu + slowWave * 8.5 + mediumWave * 4.2 + microRipple * 1.8 + impulse.cpu,
    5,
    99.4
  );

  const memory = clamp(
    serviceCfg.baseMemory + slowWave * 5.2 + mediumWave * 2.4 + microRipple * 0.9 + impulse.memory,
    12,
    98.5
  );

  const latency = clamp(
    serviceCfg.baseLatency + slowWave * 14 + mediumWave * 9 + microRipple * 4 + impulse.latency,
    12,
    950
  );

  const errorRate = clamp(
    serviceCfg.baseErrorRate +
      Math.max(0, slowWave * 0.25) +
      Math.max(0, mediumWave * 0.18) +
      Math.abs(microRipple) * 0.08 +
      impulse.errorRate,
    0.02,
    25
  );

  const throughput = clamp(
    serviceCfg.baseThroughput +
      slowWave * serviceCfg.baseThroughput * 0.14 +
      mediumWave * serviceCfg.baseThroughput * 0.07 +
      microRipple * 25 +
      impulse.throughput,
    20,
    6000
  );

  return {
    cpu_usage: round(cpu, 2),
    memory_usage: round(memory, 2),
    api_latency: round(latency, 2),
    error_rate: round(errorRate, 3),
    request_throughput: round(throughput, 1),
  };
}

export function resolveTimeParams({ from, to, intervalMs, maxPoints = 240 }) {
  const now = Date.now();
  const parsedTo = parseTimestamp(to) ?? now;
  const parsedFrom = parseTimestamp(from) ?? parsedTo - 6 * 60 * 60 * 1000;
  const validFrom = Math.min(parsedFrom, parsedTo - 60 * 1000);
  const rangeMs = Math.max(60 * 1000, parsedTo - validFrom);

  let stepMs = Number(intervalMs);
  if (!Number.isFinite(stepMs) || stepMs <= 0) {
    stepMs = Math.max(15 * 1000, Math.ceil(rangeMs / 120));
  }
  stepMs = Math.max(1000, stepMs);

  // Guard against excessive point counts while honoring step density
  if (Math.ceil(rangeMs / stepMs) > maxPoints) {
    stepMs = Math.ceil(rangeMs / maxPoints);
  }

  // Align start and end cleanly to stepMs for deterministic bucketing
  const startBucket = Math.ceil(validFrom / stepMs) * stepMs;
  const endBucket = Math.floor(parsedTo / stepMs) * stepMs;

  return {
    fromMs: validFrom,
    toMs: parsedTo,
    stepMs,
    startBucket: startBucket <= endBucket ? startBucket : validFrom,
    endBucket: startBucket <= endBucket ? endBucket : parsedTo,
  };
}

export function parseTimestamp(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  const str = String(value).trim();
  if (/^\d+$/.test(str)) {
    const num = Number(str);
    return num < 1e12 ? num * 1000 : num;
  }
  const parsed = Date.parse(str);
  return Number.isNaN(parsed) ? null : parsed;
}

export function filterServices(serviceParam) {
  if (!serviceParam || serviceParam === 'all' || serviceParam === '*') {
    return SERVICES;
  }
  const requested = String(serviceParam)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const matched = SERVICES.filter((svc) => requested.includes(svc.name.toLowerCase()));
  return matched.length > 0 ? matched : [];
}

/**
 * Generates historical time-series observations with optional server-side aggregation ops.
 */
export function generateTimeSeries({
  from,
  to,
  intervalMs,
  metric = 'all',
  service = 'all',
  aggregation = 'none',
  window: aggWindow = 5,
}) {
  const { fromMs, toMs, stepMs, startBucket, endBucket } = resolveTimeParams({ from, to, intervalMs });
  const targetServices = filterServices(service);

  const requestedMetrics =
    !metric || metric === 'all'
      ? Object.keys(METRIC_DEFINITIONS)
      : String(metric)
          .split(',')
          .map((m) => normalizeMetricKey(m.trim()))
          .filter((m) => METRIC_DEFINITIONS[m]);

  const points = [];
  for (let ts = startBucket; ts <= endBucket; ts += stepMs) {
    if (service === 'all' || !service) {
      // Aggregate cluster-wide observation across all services
      const perService = SERVICES.map((svc) => evaluateServiceMetricsAt(ts, svc));
      const aggregated = {
        cpu_usage: round(avg(perService.map((m) => m.cpu_usage)), 2),
        memory_usage: round(avg(perService.map((m) => m.memory_usage)), 2),
        api_latency: round(avg(perService.map((m) => m.api_latency)), 2),
        error_rate: round(avg(perService.map((m) => m.error_rate)), 3),
        request_throughput: round(sum(perService.map((m) => m.request_throughput)), 1),
      };

      for (const mKey of requestedMetrics) {
        points.push({
          timestamp: new Date(ts).toISOString(),
          timestampMs: ts,
          service: 'cluster-all',
          metric: mKey,
          value: aggregated[mKey],
          unit: METRIC_DEFINITIONS[mKey].unit,
        });
      }
    } else {
      for (const svc of targetServices) {
        const values = evaluateServiceMetricsAt(ts, svc);
        for (const mKey of requestedMetrics) {
          points.push({
            timestamp: new Date(ts).toISOString(),
            timestampMs: ts,
            service: svc.name,
            metric: mKey,
            value: values[mKey],
            unit: METRIC_DEFINITIONS[mKey].unit,
          });
        }
      }
    }
  }

  const normalizedAgg = String(aggregation || 'none').toLowerCase();
  const clampedWindow = Math.max(2, Math.min(20, Number(aggWindow) || 5));
  const processedPoints =
    normalizedAgg === 'moving_avg' || normalizedAgg === 'ema' || normalizedAgg === 'delta'
      ? applySeriesAggregation(points, normalizedAgg, clampedWindow)
      : points;

  return {
    from: new Date(fromMs).toISOString(),
    to: new Date(toMs).toISOString(),
    intervalMs: stepMs,
    metric: requestedMetrics.length === 1 ? requestedMetrics[0] : 'all',
    service: service || 'all',
    aggregation: normalizedAgg,
    count: processedPoints.length,
    datapoints: processedPoints,
  };
}

function applySeriesAggregation(points, mode, windowSize) {
  const buckets = new Map();
  for (const pt of points) {
    const key = `${pt.service}::${pt.metric}`;
    if (!buckets.has(key)) {
      buckets.set(key, []);
    }
    buckets.get(key).push(pt);
  }

  const transformedByRef = new Map();
  const alpha = 2 / (windowSize + 1);

  for (const seriesPts of buckets.values()) {
    seriesPts.sort((a, b) => a.timestampMs - b.timestampMs);
    let emaVal = seriesPts[0]?.value ?? 0;

    for (let i = 0; i < seriesPts.length; i++) {
      const pt = seriesPts[i];
      let nextVal = pt.value;
      if (mode === 'moving_avg') {
        const start = Math.max(0, i - windowSize + 1);
        let acc = 0;
        for (let j = start; j <= i; j++) {
          acc += seriesPts[j].value;
        }
        nextVal = round(acc / (i - start + 1), 3);
      } else if (mode === 'ema') {
        emaVal = i === 0 ? pt.value : alpha * pt.value + (1 - alpha) * emaVal;
        nextVal = round(emaVal, 3);
      } else if (mode === 'delta') {
        nextVal = i === 0 ? 0 : round(pt.value - seriesPts[i - 1].value, 3);
      }
      transformedByRef.set(pt, { ...pt, value: nextVal });
    }
  }

  return points.map((pt) => transformedByRef.get(pt) ?? pt);
}

export function normalizeMetricKey(metric) {
  const aliases = {
    cpu: 'cpu_usage',
    cpu_utilization: 'cpu_usage',
    cpu_usage: 'cpu_usage',
    memory: 'memory_usage',
    memory_utilization: 'memory_usage',
    memory_usage: 'memory_usage',
    latency: 'api_latency',
    api_latency: 'api_latency',
    error: 'error_rate',
    error_rate: 'error_rate',
    throughput: 'request_throughput',
    request_throughput: 'request_throughput',
  };
  return aliases[String(metric).toLowerCase()] || metric;
}

/**
 * Computes live/end-of-window service health rows at timestamp `atMs`.
 */
export function generateServicesHealth({ at, service = 'all' } = {}) {
  const tsMs = parseTimestamp(at) ?? Date.now();
  const bucketTs = Math.floor(tsMs / 15000) * 15000;
  const targets = filterServices(service);

  const services = targets.map((svc) => {
    const metrics = evaluateServiceMetricsAt(bucketTs, svc);
    const status = classifyServiceStatus(metrics);
    return {
      service: svc.name,
      status,
      region: svc.region,
      cpu_usage: metrics.cpu_usage,
      memory_usage: metrics.memory_usage,
      api_latency_ms: metrics.api_latency,
      error_rate_pct: metrics.error_rate,
      throughput_rps: metrics.request_throughput,
      uptime_pct: status === 'critical' ? round(svc.baseUptime - 0.12, 2) : svc.baseUptime,
      last_updated: new Date(bucketTs).toISOString(),
    };
  });

  return {
    timestamp: new Date(bucketTs).toISOString(),
    count: services.length,
    services,
  };
}

function classifyServiceStatus(metrics) {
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

/**
 * Generates deterministic incidents intersecting [from, to], with optional severity filtering.
 */
export function generateIncidents({ from, to, service = 'all', limit = 50, severity = 'all' } = {}) {
  const now = Date.now();
  const toMs = parseTimestamp(to) ?? now;
  const fromMs = parseTimestamp(from) ?? toMs - 6 * 60 * 60 * 1000;
  const serviceFilter = service && service !== 'all' ? filterServices(service).map((s) => s.name) : null;
  const severityFilter =
    severity && String(severity).toLowerCase() !== 'all'
      ? String(severity)
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      : null;

  const firstCycle = Math.floor(fromMs / CYCLE_MS);
  const lastCycle = Math.floor(toMs / CYCLE_MS);

  const incidents = [];
  for (let cycleIdx = firstCycle; cycleIdx <= lastCycle; cycleIdx++) {
    const cycleStart = cycleIdx * CYCLE_MS;
    const variant = ((cycleIdx % 3) + 3) % 3;

    // Primary incident in cycle (min 10..18)
    const primaryStart = cycleStart + 10 * 60 * 1000;
    const primaryEnd = cycleStart + 18 * 60 * 1000;
    if (primaryEnd >= fromMs && primaryStart <= toMs) {
      const template = getPrimaryIncidentTemplate(variant, cycleIdx);
      if (
        (!serviceFilter || serviceFilter.includes(template.service)) &&
        (!severityFilter || severityFilter.includes(template.severity.toLowerCase()))
      ) {
        const active = toMs < primaryEnd && toMs >= primaryStart;
        const peakMetrics = evaluateServiceMetricsAt(
          primaryStart + 4 * 60 * 1000,
          SERVICES.find((s) => s.name === template.service)
        );
        incidents.push({
          id: `INC-${1000 + (Math.abs(cycleIdx * 7 + 1) % 8999)}`,
          timestamp: new Date(primaryStart).toISOString(),
          resolved_at: active ? null : new Date(primaryEnd).toISOString(),
          severity: template.severity,
          status: active ? 'active' : 'resolved',
          service: template.service,
          title: template.title,
          summary: template.summary,
          affected_metric: template.affectedMetric,
          peak_value: peakMetrics[template.affectedMetric],
          duration_minutes: 8,
        });
      }
    }

    // Secondary incident in cycle (min 31..37)
    const secondaryStart = cycleStart + 31 * 60 * 1000;
    const secondaryEnd = cycleStart + 37 * 60 * 1000;
    if (secondaryEnd >= fromMs && secondaryStart <= toMs) {
      const targetSvc = SERVICES[Math.abs(cycleIdx) % SERVICES.length];
      if (
        (!serviceFilter || serviceFilter.includes(targetSvc.name)) &&
        (!severityFilter || severityFilter.includes('medium'))
      ) {
        const active = toMs < secondaryEnd && toMs >= secondaryStart;
        const peakMetrics = evaluateServiceMetricsAt(secondaryStart + 3 * 60 * 1000, targetSvc);
        incidents.push({
          id: `INC-${1000 + (Math.abs(cycleIdx * 13 + 3) % 8999)}`,
          timestamp: new Date(secondaryStart).toISOString(),
          resolved_at: active ? null : new Date(secondaryEnd).toISOString(),
          severity: 'medium',
          status: active ? 'investigating' : 'resolved',
          service: targetSvc.name,
          title: `Elevated p95 latency and resource pressure on ${targetSvc.name}`,
          summary: `Observed transient p95 latency spike to ${peakMetrics.api_latency} ms alongside CPU ${peakMetrics.cpu_usage}% in ${targetSvc.region}.`,
          affected_metric: 'api_latency',
          peak_value: peakMetrics.api_latency,
          duration_minutes: 6,
        });
      }
    }
  }

  incidents.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const maxItems = Math.max(1, Math.min(200, Number(limit) || 50));
  const sliced = incidents.slice(0, maxItems);

  return {
    from: new Date(fromMs).toISOString(),
    to: new Date(toMs).toISOString(),
    count: sliced.length,
    incidents: sliced,
  };
}

/**
 * Generates live service topology nodes and directed call edges at timestamp `at`.
 */
export function generateTopology({ at } = {}) {
  const health = generateServicesHealth({ at });
  const nodeMap = new Map(health.services.map((s) => [s.service, s]));
  const edges = TOPOLOGY_EDGES.map((edge) => {
    const target = nodeMap.get(edge.target);
    return {
      source: edge.source,
      target: edge.target,
      rps: target ? round(target.throughput_rps * edge.weight, 1) : 0,
      latencyMs: target ? target.api_latency_ms : 0,
      errorRatePct: target ? target.error_rate_pct : 0,
      status: target ? target.status : 'healthy',
    };
  });
  return {
    timestamp: health.timestamp,
    nodes: health.services,
    edges,
  };
}

function getPrimaryIncidentTemplate(variant, cycleIdx) {
  if (variant === 0) {
    return {
      severity: 'critical',
      service: 'inference-worker',
      title: 'Inference Worker saturation & elevated 5xx error spike',
      summary: `Batch queue surge triggered CPU saturation and p95 latency degradation across inference-worker nodes (cycle #${cycleIdx}).`,
      affectedMetric: 'error_rate',
    };
  }
  if (variant === 1) {
    return {
      severity: 'high',
      service: 'telemetry-ingestor',
      title: 'Telemetry Ingestor memory pressure & backpressure',
      summary: `Sustained ingestion burst pushed heap/memory utilization above warning threshold with downstream queue latency.`,
      affectedMetric: 'memory_usage',
    };
  }
  return {
    severity: 'high',
    service: 'auth-service',
    title: 'Auth Service token verification latency burst',
    summary: `Upstream JWKS/cache contention caused elevated authentication p95 latency and transient gateway 503 responses.`,
    affectedMetric: 'api_latency',
  };
}

/**
 * Computes current system overview KPIs combining service health and active incidents.
 */
export function generateSystemOverview({ from, to, service = 'all' } = {}) {
  const toMs = parseTimestamp(to) ?? Date.now();
  const servicesReport = generateServicesHealth({ at: toMs, service });
  const incidentsReport = generateIncidents({ from, to: toMs, service, limit: 50 });

  const svcs = servicesReport.services;
  const cpuAvg = svcs.length > 0 ? round(avg(svcs.map((s) => s.cpu_usage)), 2) : 0;
  const memAvg = svcs.length > 0 ? round(avg(svcs.map((s) => s.memory_usage)), 2) : 0;
  const latAvg = svcs.length > 0 ? round(avg(svcs.map((s) => s.api_latency_ms)), 2) : 0;
  const errAvg = svcs.length > 0 ? round(avg(svcs.map((s) => s.error_rate_pct)), 3) : 0;
  const rpsSum = svcs.length > 0 ? round(sum(svcs.map((s) => s.throughput_rps)), 1) : 0;

  const healthyCount = svcs.filter((s) => s.status === 'healthy').length;
  const degradedCount = svcs.filter((s) => s.status === 'degraded').length;
  const criticalCount = svcs.filter((s) => s.status === 'critical').length;
  const activeIncidents = incidentsReport.incidents.filter((i) => i.status !== 'resolved').length;

  let overallStatus = 'healthy';
  if (criticalCount > 0 || activeIncidents > 0 && incidentsReport.incidents.some((i) => i.status === 'active' && i.severity === 'critical')) {
    overallStatus = 'critical';
  } else if (degradedCount > 0 || activeIncidents > 0) {
    overallStatus = 'degraded';
  }

  const penalty =
    criticalCount * 22 +
    degradedCount * 10 +
    Math.max(0, cpuAvg - 70) * 0.4 +
    Math.max(0, memAvg - 75) * 0.35 +
    Math.max(0, errAvg - 1.0) * 5;
  const healthScore = round(clamp(100 - penalty, 15, 100), 1);

  return {
    timestamp: servicesReport.timestamp,
    overall_status: overallStatus,
    health_score: healthScore,
    cpu_usage: cpuAvg,
    memory_usage: memAvg,
    api_latency_ms: latAvg,
    error_rate_pct: errAvg,
    request_throughput_rps: rpsSum,
    active_incidents: activeIncidents,
    total_incidents_in_window: incidentsReport.count,
    healthy_services: healthyCount,
    degraded_services: degradedCount,
    critical_services: criticalCount,
    total_services: svcs.length,
  };
}

export function toCsv(rows, columns) {
  const escapeCell = (val) => {
    if (val === null || val === undefined) {
      return '';
    }
    const s = String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const headerLine = columns.join(',');
  const dataLines = rows.map((row) => columns.map((col) => escapeCell(row[col])).join(','));
  return [headerLine, ...dataLines].join('\n') + '\n';
}

function avg(arr) {
  return arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length;
}

function sum(arr) {
  return arr.reduce((a, b) => a + b, 0);
}
