export interface CausalPanelOptions {
  accentColor: string;
  anomalySensitivity: number;
  forecastHorizon: number;
  warningThreshold: number;
  showCausalMatrix: boolean;
  showForecastStudio: boolean;
  showWhatIfSimulator: boolean;
}

export interface SeriesPoint {
  timeMs: number;
  value: number;
}

export interface GenericSeries {
  id: string;
  name: string;
  unit: string;
  points: SeriesPoint[];
  min: number;
  max: number;
  avg: number;
  latest: number;
}

export interface CausalAnomaly {
  timeMs: number;
  value: number;
  modifiedZ: number;
  consensus: number;
}

export interface CausalShift {
  timeMs: number;
  direction: 'upward' | 'downward';
  preMean: number;
  postMean: number;
  deltaPct: number;
}

export interface CausalLink {
  source: string;
  target: string;
  lag: number;
  correlation: number;
  deltaR2: number;
  fStat: number;
  confidence: 'high' | 'medium' | 'low';
}

export interface ForecastResult {
  alpha: number;
  beta: number;
  rmse: number;
  slopePerStep: number;
  breachEtaMinutes: number | null;
  alreadyBreached: boolean;
  points: Array<{
    timeMs: number;
    point: number;
    lower95: number;
    upper95: number;
  }>;
}
