import { DataFrame, FieldType, PanelData } from '@grafana/data';
import {
  ExtractedTelemetry,
  IncidentItem,
  KpiMetricSummary,
  KpiStatus,
  MetricKey,
  OpsPulsePanelOptions,
  OverviewSnapshot,
  ServiceHealthItem,
  TelemetryPoint,
  TelemetrySeries,
} from '../types';

const KPI_CONFIG: Array<{
  key: Exclude<MetricKey, 'other'>;
  label: string;
  defaultUnit: string;
}> = [
  { key: 'cpu_usage', label: 'CPU Usage', defaultUnit: '%' },
  { key: 'memory_usage', label: 'Memory Usage', defaultUnit: '%' },
  { key: 'api_latency', label: 'API Latency (p95)', defaultUnit: 'ms' },
  { key: 'error_rate', label: 'Error Rate', defaultUnit: '%' },
  { key: 'request_throughput', label: 'Request Throughput', defaultUnit: 'req/s' },
];

export function extractTelemetryFromData(
  data: PanelData,
  options: OpsPulsePanelOptions
): ExtractedTelemetry {
  const frames = data.series ?? [];
  const extractedSeries: TelemetrySeries[] = [];
  const services: ServiceHealthItem[] = [];
  const incidents: IncidentItem[] = [];
  let overviewFromFrame: Partial<OverviewSnapshot> | null = null;
  const overviewMetricOverrides: Partial<Record<Exclude<MetricKey, 'other'>, number>> = {};

  for (const frame of frames) {
    if (!frame || frame.length === 0) {
      continue;
    }
    const kind = detectFrameKind(frame);

    if (kind === 'services') {
      services.push(...parseServicesFrame(frame));
    } else if (kind === 'incidents') {
      incidents.push(...parseIncidentsFrame(frame));
    } else if (kind === 'overview') {
      const parsed = parseOverviewFrame(frame);
      overviewFromFrame = parsed.snapshot;
      Object.assign(overviewMetricOverrides, parsed.metrics);
    } else if (kind === 'timeseries_table') {
      extractedSeries.push(...parseLongTimeSeriesTable(frame));
    } else {
      extractedSeries.push(...parseTimeSeriesFrame(frame));
    }
  }

  const kpis = buildKpis(extractedSeries, overviewMetricOverrides, options);
  const overview = buildOverview(overviewFromFrame, kpis, services, incidents, extractedSeries);

  const timeRange = {
    from: data.timeRange?.from ? data.timeRange.from.toISOString() : '',
    to: data.timeRange?.to ? data.timeRange.to.toISOString() : '',
  };

  const hasTimeSeries = extractedSeries.some((s) => s.points.length > 0);
  const hasAnyData =
    hasTimeSeries ||
    services.length > 0 ||
    incidents.length > 0 ||
    overviewFromFrame !== null;

  return {
    series: extractedSeries,
    kpis,
    services,
    incidents,
    overview,
    hasAnyData,
    hasTimeSeries,
    timeRange,
  };
}

function detectFrameKind(
  frame: DataFrame
): 'services' | 'incidents' | 'overview' | 'timeseries_table' | 'timeseries' {
  const customKind = frame.meta?.custom?.opspulseKind;
  if (
    customKind === 'services' ||
    customKind === 'incidents' ||
    customKind === 'overview' ||
    customKind === 'timeseries_table' ||
    customKind === 'timeseries'
  ) {
    return customKind;
  }

  const fieldNames = new Set(frame.fields.map((f) => f.name.toLowerCase()));
  if (fieldNames.has('overall_status') || fieldNames.has('health_score')) {
    return 'overview';
  }
  if (fieldNames.has('severity') && fieldNames.has('title') && fieldNames.has('service')) {
    return 'incidents';
  }
  if (fieldNames.has('service') && fieldNames.has('status') && fieldNames.has('uptime_pct')) {
    return 'services';
  }
  if (
    (fieldNames.has('time') || fieldNames.has('timestamp')) &&
    fieldNames.has('metric') &&
    fieldNames.has('value')
  ) {
    return 'timeseries_table';
  }
  return 'timeseries';
}

function fieldIndex(frame: DataFrame, ...names: string[]): number {
  for (const name of names) {
    const idx = frame.fields.findIndex((f) => f.name.toLowerCase() === name.toLowerCase());
    if (idx >= 0) {
      return idx;
    }
  }
  return -1;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function toTimestampMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function toISOStringOrNull(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const ms = toTimestampMs(value);
  return ms !== null ? new Date(ms).toISOString() : String(value);
}

function parseServicesFrame(frame: DataFrame): ServiceHealthItem[] {
  const idxService = fieldIndex(frame, 'service');
  const idxStatus = fieldIndex(frame, 'status');
  const idxRegion = fieldIndex(frame, 'region');
  const idxCpu = fieldIndex(frame, 'cpu_usage', 'cpu');
  const idxMem = fieldIndex(frame, 'memory_usage', 'memory');
  const idxLat = fieldIndex(frame, 'api_latency_ms', 'api_latency', 'latency');
  const idxErr = fieldIndex(frame, 'error_rate_pct', 'error_rate');
  const idxRps = fieldIndex(frame, 'throughput_rps', 'request_throughput');
  const idxUptime = fieldIndex(frame, 'uptime_pct', 'uptime');
  const idxUpdated = fieldIndex(frame, 'last_updated', 'timestamp');

  const items: ServiceHealthItem[] = [];
  for (let row = 0; row < frame.length; row++) {
    const get = (idx: number): unknown => (idx >= 0 ? frame.fields[idx].values[row] : undefined);
    items.push({
      service: String(get(idxService) ?? `service-${row + 1}`),
      status: String(get(idxStatus) ?? 'unknown').toLowerCase(),
      region: String(get(idxRegion) ?? 'default'),
      cpu_usage: toFiniteNumber(get(idxCpu)),
      memory_usage: toFiniteNumber(get(idxMem)),
      api_latency_ms: toFiniteNumber(get(idxLat)),
      error_rate_pct: toFiniteNumber(get(idxErr)),
      throughput_rps: toFiniteNumber(get(idxRps)),
      uptime_pct: toFiniteNumber(get(idxUptime)),
      last_updated: toISOStringOrNull(get(idxUpdated)) ?? '',
    });
  }
  return items;
}

function parseIncidentsFrame(frame: DataFrame): IncidentItem[] {
  const idxId = fieldIndex(frame, 'id');
  const idxTs = fieldIndex(frame, 'timestamp', 'time');
  const idxResolved = fieldIndex(frame, 'resolved_at');
  const idxSeverity = fieldIndex(frame, 'severity');
  const idxStatus = fieldIndex(frame, 'status');
  const idxService = fieldIndex(frame, 'service');
  const idxTitle = fieldIndex(frame, 'title');
  const idxSummary = fieldIndex(frame, 'summary');
  const idxMetric = fieldIndex(frame, 'affected_metric');
  const idxPeak = fieldIndex(frame, 'peak_value');
  const idxDuration = fieldIndex(frame, 'duration_minutes');

  const items: IncidentItem[] = [];
  for (let row = 0; row < frame.length; row++) {
    const get = (idx: number): unknown => (idx >= 0 ? frame.fields[idx].values[row] : undefined);
    items.push({
      id: String(get(idxId) ?? `INC-${row + 1}`),
      timestamp: toISOStringOrNull(get(idxTs)) ?? '',
      resolved_at: toISOStringOrNull(get(idxResolved)),
      severity: String(get(idxSeverity) ?? 'medium').toLowerCase(),
      status: String(get(idxStatus) ?? 'resolved').toLowerCase(),
      service: String(get(idxService) ?? 'unknown'),
      title: String(get(idxTitle) ?? 'Incident'),
      summary: String(get(idxSummary) ?? ''),
      affected_metric: String(get(idxMetric) ?? ''),
      peak_value: toFiniteNumber(get(idxPeak)),
      duration_minutes: toFiniteNumber(get(idxDuration)),
    });
  }
  return items;
}

function parseOverviewFrame(frame: DataFrame): {
  snapshot: Partial<OverviewSnapshot>;
  metrics: Partial<Record<Exclude<MetricKey, 'other'>, number>>;
} {
  const get = (name: string): unknown => {
    const idx = fieldIndex(frame, name);
    return idx >= 0 ? frame.fields[idx].values[0] : undefined;
  };

  const metrics: Partial<Record<Exclude<MetricKey, 'other'>, number>> = {};
  const cpu = toFiniteNumber(get('cpu_usage'));
  const mem = toFiniteNumber(get('memory_usage'));
  const lat = toFiniteNumber(get('api_latency_ms'));
  const err = toFiniteNumber(get('error_rate_pct'));
  const rps = toFiniteNumber(get('request_throughput_rps'));

  if (cpu !== null) {
    metrics.cpu_usage = cpu;
  }
  if (mem !== null) {
    metrics.memory_usage = mem;
  }
  if (lat !== null) {
    metrics.api_latency = lat;
  }
  if (err !== null) {
    metrics.error_rate = err;
  }
  if (rps !== null) {
    metrics.request_throughput = rps;
  }

  const rawStatus = String(get('overall_status') ?? 'unknown').toLowerCase();
  const overallStatus: OverviewSnapshot['overallStatus'] =
    rawStatus === 'healthy' || rawStatus === 'degraded' || rawStatus === 'critical'
      ? rawStatus
      : 'unknown';

  return {
    snapshot: {
      overallStatus,
      healthScore: toFiniteNumber(get('health_score')),
      activeIncidents: toFiniteNumber(get('active_incidents')) ?? 0,
      totalIncidents: toFiniteNumber(get('total_incidents_in_window')) ?? 0,
      healthyServices: toFiniteNumber(get('healthy_services')) ?? 0,
      degradedServices: toFiniteNumber(get('degraded_services')) ?? 0,
      criticalServices: toFiniteNumber(get('critical_services')) ?? 0,
      totalServices: toFiniteNumber(get('total_services')) ?? 0,
      lastUpdated: toISOStringOrNull(get('timestamp')),
    },
    metrics,
  };
}

function parseLongTimeSeriesTable(frame: DataFrame): TelemetrySeries[] {
  const idxTime = fieldIndex(frame, 'time', 'timestamp');
  const idxService = fieldIndex(frame, 'service');
  const idxMetric = fieldIndex(frame, 'metric');
  const idxValue = fieldIndex(frame, 'value');
  const idxUnit = fieldIndex(frame, 'unit');

  if (idxTime < 0 || idxMetric < 0 || idxValue < 0) {
    return [];
  }

  const grouped = new Map<
    string,
    { service: string; metric: string; unit: string; points: TelemetryPoint[] }
  >();

  for (let row = 0; row < frame.length; row++) {
    const ts = toTimestampMs(frame.fields[idxTime].values[row]);
    const val = toFiniteNumber(frame.fields[idxValue].values[row]);
    if (ts === null || val === null) {
      continue;
    }
    const metric = String(frame.fields[idxMetric].values[row] ?? 'metric');
    const service = idxService >= 0 ? String(frame.fields[idxService].values[row] ?? 'cluster-all') : 'cluster-all';
    const unit = idxUnit >= 0 ? String(frame.fields[idxUnit].values[row] ?? '') : '';
    const key = `${service}:${metric}`;
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = { service, metric, unit, points: [] };
      grouped.set(key, bucket);
    }
    bucket.points.push({ timeMs: ts, value: val });
  }

  return Array.from(grouped.entries()).map(([id, bucket]) =>
    finalizeSeries(id, bucket.metric, bucket.service, bucket.unit, bucket.points)
  );
}

function parseTimeSeriesFrame(frame: DataFrame): TelemetrySeries[] {
  const timeField = frame.fields.find(
    (f) => f.type === FieldType.time || f.name.toLowerCase() === 'time' || f.name.toLowerCase() === 'timestamp'
  );
  if (!timeField) {
    return [];
  }

  const numericFields = frame.fields.filter((f) => f !== timeField && f.type === FieldType.number);
  if (numericFields.length === 0) {
    return [];
  }

  return numericFields.map((field, idx) => {
    const points: TelemetryPoint[] = [];
    for (let row = 0; row < frame.length; row++) {
      const ts = toTimestampMs(timeField.values[row]);
      const val = toFiniteNumber(field.values[row]);
      if (ts !== null && val !== null) {
        points.push({ timeMs: ts, value: val });
      }
    }

    const rawMetric = field.labels?.metric || field.name || frame.name || `series_${idx + 1}`;
    const service = field.labels?.service || 'cluster-all';
    const displayName =
      field.config?.displayNameFromDS ||
      field.config?.displayName ||
      (service && service !== 'cluster-all' ? `${rawMetric} (${service})` : rawMetric);
    const unit = mapGrafanaUnit(field.config?.unit, classifyMetricKey(rawMetric));
    const id = `${frame.refId || 'Q'}:${service}:${rawMetric}:${idx}`;

    return finalizeSeries(id, displayName, service, unit, points, rawMetric);
  });
}

function finalizeSeries(
  id: string,
  displayName: string,
  service: string,
  unit: string,
  rawPoints: TelemetryPoint[],
  metricNameHint?: string
): TelemetrySeries {
  const points = [...rawPoints].sort((a, b) => a.timeMs - b.timeMs);
  const metricKey = classifyMetricKey(metricNameHint || displayName);
  const resolvedUnit = mapGrafanaUnit(unit, metricKey);

  if (points.length === 0) {
    return {
      id,
      name: displayName,
      metricKey,
      service,
      unit: resolvedUnit,
      points: [],
      latest: null,
      previous: null,
      min: null,
      max: null,
      avg: null,
    };
  }

  let min = points[0].value;
  let max = points[0].value;
  let sum = 0;
  for (const pt of points) {
    if (pt.value < min) {
      min = pt.value;
    }
    if (pt.value > max) {
      max = pt.value;
    }
    sum += pt.value;
  }

  return {
    id,
    name: displayName,
    metricKey,
    service,
    unit: resolvedUnit,
    points,
    latest: points[points.length - 1].value,
    previous: points.length > 1 ? points[points.length - 2].value : null,
    min,
    max,
    avg: sum / points.length,
  };
}

export function classifyMetricKey(name: string): MetricKey {
  const lower = name.toLowerCase();
  if (lower.includes('cpu')) {
    return 'cpu_usage';
  }
  if (lower.includes('mem')) {
    return 'memory_usage';
  }
  if (lower.includes('latency') || lower.includes('duration') || lower.includes('p95')) {
    return 'api_latency';
  }
  if (lower.includes('error')) {
    return 'error_rate';
  }
  if (lower.includes('throughput') || lower.includes('rps') || lower.includes('req')) {
    return 'request_throughput';
  }
  return 'other';
}

function mapGrafanaUnit(unit: string | undefined, key: MetricKey): string {
  if (unit === 'percent') {
    return '%';
  }
  if (unit === 'ms') {
    return 'ms';
  }
  if (unit === 'reqps') {
    return 'req/s';
  }
  if (unit) {
    return unit;
  }
  switch (key) {
    case 'cpu_usage':
    case 'memory_usage':
    case 'error_rate':
      return '%';
    case 'api_latency':
      return 'ms';
    case 'request_throughput':
      return 'req/s';
    default:
      return '';
  }
}

function buildKpis(
  seriesList: TelemetrySeries[],
  overviewOverrides: Partial<Record<Exclude<MetricKey, 'other'>, number>>,
  options: OpsPulsePanelOptions
): KpiMetricSummary[] {
  return KPI_CONFIG.map((cfg) => {
    const matching = seriesList.filter((s) => s.metricKey === cfg.key && s.points.length > 0);
    const primary = matching[0];
    const overrideVal = overviewOverrides[cfg.key];

    const value =
      matching.length > 0
        ? avgNullable(matching.map((s) => s.latest))
        : overrideVal !== undefined
          ? overrideVal
          : null;

    const avg = matching.length > 0 ? avgNullable(matching.map((s) => s.avg)) : value;
    const min = primary?.min ?? value;
    const max = primary?.max ?? value;
    const deltaPct =
      value !== null && avg !== null && avg !== 0 ? ((value - avg) / Math.abs(avg)) * 100 : null;
    const sparkline = primary ? primary.points.slice(-24).map((p) => p.value) : [];

    const threshold =
      cfg.key === 'cpu_usage'
        ? options.cpuWarningThreshold
        : cfg.key === 'memory_usage'
          ? options.memoryWarningThreshold
          : cfg.key === 'error_rate'
            ? options.errorRateThreshold
            : null;

    let status: KpiStatus = 'unavailable';
    if (value !== null) {
      status = 'normal';
      if (threshold !== null) {
        if (value >= threshold * 1.15) {
          status = 'critical';
        } else if (value >= threshold) {
          status = 'warning';
        }
      } else if (cfg.key === 'api_latency') {
        if (value >= 300) {
          status = 'critical';
        } else if (value >= 180) {
          status = 'warning';
        }
      }
    }

    return {
      key: cfg.key,
      label: cfg.label,
      value,
      unit: primary?.unit || cfg.defaultUnit,
      deltaPct,
      min,
      max,
      avg,
      threshold,
      status,
      sparkline,
    };
  });
}

function buildOverview(
  explicit: Partial<OverviewSnapshot> | null,
  kpis: KpiMetricSummary[],
  services: ServiceHealthItem[],
  incidents: IncidentItem[],
  series: TelemetrySeries[]
): OverviewSnapshot {
  const activeIncidents =
    explicit?.activeIncidents ?? incidents.filter((i) => i.status !== 'resolved').length;
  const totalIncidents = explicit?.totalIncidents ?? incidents.length;

  const healthyServices =
    explicit?.healthyServices ?? services.filter((s) => s.status === 'healthy').length;
  const degradedServices =
    explicit?.degradedServices ?? services.filter((s) => s.status === 'degraded').length;
  const criticalServices =
    explicit?.criticalServices ?? services.filter((s) => s.status === 'critical').length;
  const totalServices = explicit?.totalServices ?? services.length;

  const criticalKpis = kpis.filter((k) => k.status === 'critical').length;
  const warningKpis = kpis.filter((k) => k.status === 'warning').length;

  let overallStatus: OverviewSnapshot['overallStatus'] = explicit?.overallStatus ?? 'unknown';
  if (criticalKpis > 0 || criticalServices > 0 || activeIncidents > 0) {
    overallStatus =
      criticalKpis > 0 || criticalServices > 0 || incidents.some((i) => i.status !== 'resolved' && i.severity === 'critical')
        ? 'critical'
        : 'degraded';
  } else if (warningKpis > 0 || degradedServices > 0) {
    overallStatus = 'degraded';
  } else if (kpis.some((k) => k.value !== null) || services.length > 0) {
    if (overallStatus === 'unknown') {
      overallStatus = 'healthy';
    }
  }

  let healthScore = explicit?.healthScore ?? null;
  if (healthScore === null && (kpis.some((k) => k.value !== null) || services.length > 0)) {
    const score = Math.max(
      10,
      Math.min(100, 100 - criticalKpis * 20 - warningKpis * 10 - criticalServices * 18 - degradedServices * 8 - activeIncidents * 10)
    );
    healthScore = Math.round(score * 10) / 10;
  }

  let lastUpdated = explicit?.lastUpdated ?? null;
  if (!lastUpdated) {
    const allLastTs = series
      .map((s) => (s.points.length > 0 ? s.points[s.points.length - 1].timeMs : 0))
      .filter((t) => t > 0);
    if (allLastTs.length > 0) {
      lastUpdated = new Date(Math.max(...allLastTs)).toISOString();
    }
  }

  return {
    overallStatus,
    healthScore,
    activeIncidents,
    totalIncidents,
    healthyServices,
    degradedServices,
    criticalServices,
    totalServices,
    lastUpdated,
  };
}

function avgNullable(nums: Array<number | null>): number | null {
  const valid = nums.filter((n): n is number => n !== null && Number.isFinite(n));
  if (valid.length === 0) {
    return null;
  }
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

export function buildAiPayload(
  telemetry: ExtractedTelemetry,
  options: OpsPulsePanelOptions
) {
  const kpis: Record<string, number> = {};
  for (const kpi of telemetry.kpis) {
    if (kpi.value !== null) {
      kpis[kpi.key] = Math.round(kpi.value * 1000) / 1000;
    }
  }

  return {
    timeRange: telemetry.timeRange,
    thresholds: {
      cpuWarning: options.cpuWarningThreshold,
      memoryWarning: options.memoryWarningThreshold,
      errorRateWarning: options.errorRateThreshold,
    },
    kpis,
    series: telemetry.series.slice(0, 15).map((s) => ({
      name: s.name,
      unit: s.unit,
      latest: s.latest,
      min: s.min,
      max: s.max,
      avg: s.avg !== null ? Math.round(s.avg * 1000) / 1000 : null,
      count: s.points.length,
      recentPoints: s.points.slice(-12).map((pt) => ({
        time: new Date(pt.timeMs).toISOString(),
        value: pt.value,
      })),
    })),
    services: telemetry.services,
    incidents: telemetry.incidents.slice(0, 20),
  };
}

export function formatMetricValue(value: number | null, unit: string): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  if (unit === 'req/s' || unit === 'reqps') {
    return `${Math.round(value).toLocaleString()} req/s`;
  }
  if (unit === 'ms') {
    return `${value.toFixed(1)} ms`;
  }
  if (unit === '%') {
    return `${value.toFixed(2)}%`;
  }
  return `${value.toFixed(2)}${unit ? ` ${unit}` : ''}`;
}
