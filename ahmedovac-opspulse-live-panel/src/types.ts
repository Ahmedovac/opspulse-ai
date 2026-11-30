export interface LivePanelOptions {
  wsUrl: string;
  serviceFilter: string;
  streamIntervalMs: number;
  autoConnect: boolean;
  accentColor: string;
  showTopology: boolean;
  showLiveFeed: boolean;
  maxFeedItems: number;
}

export interface LiveServiceNode {
  service: string;
  region: string;
  status: 'healthy' | 'degraded' | 'critical' | string;
  cpu_usage: number;
  memory_usage: number;
  api_latency: number;
  error_rate: number;
  request_throughput: number;
  spiked?: boolean;
}

export interface LiveTopologyEdge {
  source: string;
  target: string;
  rps: number;
  latencyMs: number;
  errorRatePct: number;
  status: string;
}

export interface LiveClusterSnapshot {
  cpu_usage: number;
  memory_usage: number;
  api_latency: number;
  error_rate: number;
  request_throughput: number;
}

export interface LiveFeedEntry {
  id: string;
  timestamp: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
}

export interface LiveTickMessage {
  type: 'telemetry_tick';
  seq: number;
  timestamp: string;
  timestampMs: number;
  cluster: LiveClusterSnapshot;
  services: LiveServiceNode[];
  topologyEdges: LiveTopologyEdge[];
  activeSpikes?: Array<{ service: string; metric: string; remainingMs: number }>;
  alert?: { severity: string; message: string } | null;
}
