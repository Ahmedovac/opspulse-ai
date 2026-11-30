export type ChartDisplayMode = 'area' | 'line' | 'bars';

export interface OpsPulsePanelOptions {
  accentColor: string;
  cpuWarningThreshold: number;
  memoryWarningThreshold: number;
  errorRateThreshold: number;
  showOverview: boolean;
  showKpis: boolean;
  showChart: boolean;
  showServices: boolean;
  showIncidents: boolean;
  showAiAnalysis: boolean;
  chartDisplayMode: ChartDisplayMode;
  aiGatewayUrl: string;
  anomalySensitivity?: number;
  forecastHorizon?: number;
  showAnomalyMarkers?: boolean;
  showForecastOverlay?: boolean;
}

export type SimpleOptions = OpsPulsePanelOptions;

export type MetricKey =
  | 'cpu_usage'
  | 'memory_usage'
  | 'api_latency'
  | 'error_rate'
  | 'request_throughput'
  | 'other';

export interface TelemetryPoint {
  timeMs: number;
  value: number;
}

export interface TelemetrySeries {
  id: string;
  name: string;
  metricKey: MetricKey;
  service: string;
  unit: string;
  points: TelemetryPoint[];
  latest: number | null;
  previous: number | null;
  min: number | null;
  max: number | null;
  avg: number | null;
}

export type KpiStatus = 'normal' | 'warning' | 'critical' | 'unavailable';

export interface KpiMetricSummary {
  key: Exclude<MetricKey, 'other'>;
  label: string;
  value: number | null;
  unit: string;
  deltaPct: number | null;
  min: number | null;
  max: number | null;
  avg: number | null;
  threshold: number | null;
  status: KpiStatus;
  sparkline: number[];
}

export interface ServiceHealthItem {
  service: string;
  status: 'healthy' | 'degraded' | 'critical' | string;
  region: string;
  cpu_usage: number | null;
  memory_usage: number | null;
  api_latency_ms: number | null;
  error_rate_pct: number | null;
  throughput_rps: number | null;
  uptime_pct: number | null;
  last_updated: string;
}

export interface IncidentItem {
  id: string;
  timestamp: string;
  resolved_at: string | null;
  severity: 'critical' | 'high' | 'medium' | 'low' | string;
  status: 'active' | 'investigating' | 'mitigated' | 'resolved' | string;
  service: string;
  title: string;
  summary: string;
  affected_metric: string;
  peak_value: number | null;
  duration_minutes: number | null;
}

export interface OverviewSnapshot {
  overallStatus: 'healthy' | 'degraded' | 'critical' | 'unknown';
  healthScore: number | null;
  activeIncidents: number;
  totalIncidents: number;
  healthyServices: number;
  degradedServices: number;
  criticalServices: number;
  totalServices: number;
  lastUpdated: string | null;
}

export interface ExtractedTelemetry {
  series: TelemetrySeries[];
  kpis: KpiMetricSummary[];
  services: ServiceHealthItem[];
  incidents: IncidentItem[];
  overview: OverviewSnapshot;
  hasAnyData: boolean;
  hasTimeSeries: boolean;
  timeRange: {
    from: string;
    to: string;
  };
}

export interface AiMeasuredFinding {
  metric: string;
  observation: string;
  thresholdBreached: boolean;
}

export interface AiDetectedAnomaly {
  metric: string;
  description: string;
  evidence: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | string;
}

export interface AiRootCauseHypothesis {
  hypothesis: string;
  confidence: 'high' | 'medium' | 'low' | string;
  supportingEvidence: string;
  verificationStep: string;
  confirmed: boolean;
}

export interface AiRecommendedAction {
  priority: 'immediate' | 'short_term' | 'preventive' | string;
  action: string;
  rationale: string;
}

export interface AiRiskAssessment {
  overallRisk: 'critical' | 'high' | 'medium' | 'low' | string;
  impactScope: string;
  trend: 'degrading' | 'stable' | 'improving' | 'unknown' | string;
  dataCompleteness: 'complete' | 'partial' | 'limited' | string;
}

export interface AiAnalysisResult {
  incidentSummary: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'normal' | string;
  measuredFindings: AiMeasuredFinding[];
  detectedAnomalies: AiDetectedAnomaly[];
  possibleRootCauses: AiRootCauseHypothesis[];
  recommendedActions: AiRecommendedAction[];
  riskAssessment: AiRiskAssessment;
  limitations: string[];
}

export interface AiAnalysisMeta {
  provider: string;
  model: string;
  requestedModel?: string;
  freeOnly?: boolean;
  isRealLlm?: boolean;
  isClientSideAi?: boolean;
  analyzedAt: string;
  latencyMs: number;
  fallbackUsed: boolean;
  notice?: string | null;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  } | null;
}

export interface AiAnalysisResponse {
  analysis: AiAnalysisResult;
  meta: AiAnalysisMeta;
}
