import {
  AiAnalysisResponse,
  ExtractedTelemetry,
  MetricKey,
  OpsPulsePanelOptions,
  TelemetryPoint,
  TelemetrySeries,
} from '../types';

export interface EnsembleAnomalyPoint {
  seriesId: string;
  seriesName: string;
  metricKey: MetricKey;
  unit: string;
  timeMs: number;
  value: number;
  modifiedZScore: number;
  ewmaResidual: number;
  consensusScore: number;
  methods: string[];
  severity: 'critical' | 'high' | 'medium';
}

export interface ChangepointEvent {
  seriesId: string;
  seriesName: string;
  metricKey: MetricKey;
  unit: string;
  timeMs: number;
  index: number;
  direction: 'upward' | 'downward';
  preMean: number;
  postMean: number;
  deltaPct: number;
  cusumMagnitude: number;
}

export interface CausalEdge {
  sourceSeries: string;
  sourceMetric: MetricKey;
  targetSeries: string;
  targetMetric: MetricKey;
  optimalLag: number;
  correlation: number;
  deltaR2: number;
  fStat: number;
  confidence: 'high' | 'medium' | 'low';
}

export interface ForecastPoint {
  timeMs: number;
  point: number;
  lower95: number;
  upper95: number;
}

export interface SeriesForecast {
  seriesId: string;
  seriesName: string;
  metricKey: MetricKey;
  unit: string;
  alpha: number;
  beta: number;
  rmse: number;
  trendSlopePerStep: number;
  threshold: number | null;
  alreadyBreached: boolean;
  slaBreachEtaMinutes: number | null;
  points: ForecastPoint[];
}

export interface ClientAiAnalysisReport {
  anomalies: EnsembleAnomalyPoint[];
  changepoints: ChangepointEvent[];
  causalEdges: CausalEdge[];
  primaryDriver: {
    seriesName: string;
    metricKey: MetricKey;
    outgoingScore: number;
  } | null;
  forecasts: SeriesForecast[];
  compositeRiskScore: number;
  computeMs: number;
  asAiResponse: AiAnalysisResponse;
}

export interface BenchmarkMetrics {
  precision: number;
  recall: number;
  f1: number;
}

export interface ClientAiBenchmarkReport {
  ensemble: BenchmarkMetrics;
  standardZScore: BenchmarkMetrics;
  staticThreshold: BenchmarkMetrics;
  causalDirectionRecovered: boolean;
  discoveredCausalLag: number;
  changepointErrorSteps: number;
  holtRmse: number;
}

function median(sorted: number[]): number {
  if (sorted.length === 0) {
    return 0;
  }
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

function mean(arr: number[]): number {
  if (arr.length === 0) {
    return 0;
  }
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stddev(arr: number[], avgVal?: number): number {
  if (arr.length < 2) {
    return 0;
  }
  const m = avgVal ?? mean(arr);
  const variance = arr.reduce((acc, v) => acc + (v - m) * (v - m), 0) / arr.length;
  return Math.sqrt(variance);
}

/**
 * Stage 1: Ensemble Anomaly Detection combining:
 * 1) Robust Modified Z-Score via Median Absolute Deviation (MAD)
 * 2) Exponentially Weighted Moving Average (EWMA, lambda=0.25) control chart
 * 3) Tukey Interquartile Range (IQR) fences
 */
export function detectEnsembleAnomalies(
  series: TelemetrySeries,
  sensitivity = 2.5
): EnsembleAnomalyPoint[] {
  const pts = series.points;
  if (pts.length < 5) {
    return [];
  }

  const values = pts.map((p) => p.value);
  const sorted = [...values].sort((a, b) => a - b);
  const med = median(sorted);
  const absDevs = values.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
  const mad = median(absDevs);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  const iqrUpper = q3 + 1.5 * iqr;
  const iqrLower = q1 - 1.5 * iqr;

  const sigma = stddev(values, mean(values));
  const robustScale = mad > 1e-9 ? mad / 0.6745 : Math.max(iqr / 1.349, sigma, 1e-6);

  const lambda = 0.25;
  let ewma = values[0];
  const ewmaResiduals: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const residual = values[i] - ewma;
    ewmaResiduals.push(residual);
    ewma = lambda * values[i] + (1 - lambda) * ewma;
  }
  const resStd = Math.max(stddev(ewmaResiduals), 1e-6);

  const anomalies: EnsembleAnomalyPoint[] = [];
  for (let i = 0; i < pts.length; i++) {
    const val = values[i];
    const modZ = (val - med) / robustScale;
    const ewmaZ = Math.abs(ewmaResiduals[i]) / resStd;
    const iqrFlag = iqr > 1e-9 && (val > iqrUpper || val < iqrLower);
    const madFlag = Math.abs(modZ) >= sensitivity;
    const ewmaFlag = ewmaZ >= sensitivity * 0.95;

    const methods: string[] = [];
    let score = 0;
    if (madFlag) {
      methods.push('MAD-Z');
      score += 0.45;
    }
    if (ewmaFlag) {
      methods.push('EWMA');
      score += 0.35;
    }
    if (iqrFlag) {
      methods.push('IQR');
      score += 0.2;
    }

    if (score >= 0.55 || Math.abs(modZ) >= sensitivity * 1.35) {
      const severity: EnsembleAnomalyPoint['severity'] =
        score >= 0.9 || Math.abs(modZ) >= sensitivity * 1.6
          ? 'critical'
          : score >= 0.75
            ? 'high'
            : 'medium';

      anomalies.push({
        seriesId: series.id,
        seriesName: series.name,
        metricKey: series.metricKey,
        unit: series.unit,
        timeMs: pts[i].timeMs,
        value: val,
        modifiedZScore: Math.round(modZ * 100) / 100,
        ewmaResidual: Math.round(ewmaResiduals[i] * 100) / 100,
        consensusScore: Math.round(Math.min(1, score) * 100) / 100,
        methods,
        severity,
      });
    }
  }

  return anomalies;
}

/**
 * Stage 2: Two-Sided CUSUM Changepoint & Regime-Shift Detector with onset backtracking.
 */
export function detectChangepoints(series: TelemetrySeries): ChangepointEvent[] {
  const pts = series.points;
  if (pts.length < 8) {
    return [];
  }

  const values = pts.map((p) => p.value);
  const baselineEnd = Math.max(4, Math.floor(values.length * 0.35));
  const baselineSlice = values.slice(0, baselineEnd);
  let targetMean = mean(baselineSlice);
  const baseSigma = Math.max(stddev(baselineSlice), stddev(values) * 0.35, 1e-4);

  const k = 0.5 * baseSigma;
  const h = 3.5 * baseSigma;
  let sPos = 0;
  let sNeg = 0;
  const events: ChangepointEvent[] = [];
  let windowStart = 0;

  for (let i = 1; i < pts.length; i++) {
    const x = values[i];
    sPos = Math.max(0, sPos + (x - targetMean - k));
    sNeg = Math.max(0, sNeg + (targetMean - x - k));

    if ((sPos > h || sNeg > h) && i - windowStart >= 4 && i < pts.length - 1) {
      const direction: ChangepointEvent['direction'] = sPos >= sNeg ? 'upward' : 'downward';

      // Backtrack within [windowStart + 2, i] to locate exact regime-shift onset via max cumulative deviation
      let onsetIdx = i;
      let bestScore = -Infinity;
      const seg = values.slice(windowStart, i + 1);
      const segMean = mean(seg);
      let cum = 0;
      for (let t = windowStart; t < i; t++) {
        cum += values[t] - segMean;
        const score = direction === 'upward' ? -cum : cum;
        if (score > bestScore && t >= windowStart + 2) {
          bestScore = score;
          onsetIdx = t + 1;
        }
      }

      const preSlice = values.slice(Math.max(0, onsetIdx - 4), onsetIdx);
      const postSlice = values.slice(onsetIdx, Math.min(values.length, onsetIdx + 4));
      const preMean = mean(preSlice);
      const postMean = mean(postSlice);
      const deltaPct = preMean !== 0 ? ((postMean - preMean) / Math.abs(preMean)) * 100 : 0;

      events.push({
        seriesId: series.id,
        seriesName: series.name,
        metricKey: series.metricKey,
        unit: series.unit,
        timeMs: pts[onsetIdx].timeMs,
        index: onsetIdx,
        direction,
        preMean: Math.round(preMean * 100) / 100,
        postMean: Math.round(postMean * 100) / 100,
        deltaPct: Math.round(deltaPct * 10) / 10,
        cusumMagnitude: Math.round((Math.max(sPos, sNeg) / baseSigma) * 100) / 100,
      });

      targetMean = postMean;
      sPos = 0;
      sNeg = 0;
      windowStart = onsetIdx;
    }
  }

  return events;
}

/**
 * Solves dense linear system A*x = b via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, idx) => [...row, b[idx]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) {
      return null;
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) {
        continue;
      }
      const factor = M[r][col];
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

function fitRidgeOLS(X: number[][], y: number[], ridge = 1e-4): { sse: number; r2: number } {
  const n = y.length;
  const p = X[0]?.length ?? 0;
  if (n <= p || p === 0) {
    return { sse: Infinity, r2: 0 };
  }

  const XtX: number[][] = Array.from({ length: p }, () => Array(p).fill(0));
  const Xty: number[] = Array(p).fill(0);

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      Xty[j] += X[i][j] * y[i];
      for (let k = 0; k < p; k++) {
        XtX[j][k] += X[i][j] * X[i][k];
      }
    }
  }
  for (let j = 1; j < p; j++) {
    XtX[j][j] += ridge;
  }

  const beta = solveLinearSystem(XtX, Xty);
  if (!beta) {
    return { sse: Infinity, r2: 0 };
  }

  const yMean = mean(y);
  let sse = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    let pred = 0;
    for (let j = 0; j < p; j++) {
      pred += X[i][j] * beta[j];
    }
    sse += (y[i] - pred) * (y[i] - pred);
    sst += (y[i] - yMean) * (y[i] - yMean);
  }
  const r2 = sst > 1e-12 ? Math.max(0, 1 - sse / sst) : 0;
  return { sse, r2 };
}

function pearsonCrossCorr(x: number[], y: number[], lag: number): number {
  const n = Math.min(x.length, y.length);
  if (n - lag < 5) {
    return 0;
  }
  const xs = x.slice(0, n - lag);
  const ys = y.slice(lag, n);
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < xs.length; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  return denom > 1e-10 ? num / denom : 0;
}

/**
 * Stage 3: Lag-Aware Granger-Style Causal Graph Inference across multi-metric DataFrames.
 * Compares restricted AR(p) vs. unrestricted ARX(p) models to identify lead-lag propagation.
 */
export function inferCausalGraph(
  seriesList: TelemetrySeries[],
  maxLag = 3
): { edges: CausalEdge[]; primaryDriver: ClientAiAnalysisReport['primaryDriver'] } {
  const candidates = seriesList.filter((s) => s.points.length >= 10).slice(0, 8);
  if (candidates.length < 2) {
    return { edges: [], primaryDriver: null };
  }

  const edges: CausalEdge[] = [];
  const outgoingScores = new Map<string, { seriesName: string; metricKey: MetricKey; score: number }>();

  for (let i = 0; i < candidates.length; i++) {
    for (let j = 0; j < candidates.length; j++) {
      if (i === j) {
        continue;
      }
      const src = candidates[i];
      const dst = candidates[j];
      const n = Math.min(src.points.length, dst.points.length);
      if (n < maxLag + 6) {
        continue;
      }

      const xVals = src.points.slice(-n).map((p) => p.value);
      const yVals = dst.points.slice(-n).map((p) => p.value);

      if (stddev(xVals) < 1e-6 || stddev(yVals) < 1e-6) {
        continue;
      }

      // Find optimal lag via cross-correlation for lags 1..maxLag
      let bestLag = 1;
      let bestCorr = 0;
      for (let lag = 1; lag <= maxLag; lag++) {
        const r = pearsonCrossCorr(xVals, yVals, lag);
        if (Math.abs(r) > Math.abs(bestCorr)) {
          bestCorr = r;
          bestLag = lag;
        }
      }

      // Granger-style F-test comparing AR(p) vs ARX(p) with lag order p = min(2, maxLag)
      const pOrder = Math.min(2, maxLag);
      const yTarget: number[] = [];
      const xRestricted: number[][] = [];
      const xUnrestricted: number[][] = [];

      for (let t = pOrder; t < n; t++) {
        yTarget.push(yVals[t]);
        const arRow = [1];
        const arxRow = [1];
        for (let k = 1; k <= pOrder; k++) {
          arRow.push(yVals[t - k]);
          arxRow.push(yVals[t - k]);
        }
        for (let k = 1; k <= pOrder; k++) {
          arxRow.push(xVals[t - k]);
        }
        xRestricted.push(arRow);
        xUnrestricted.push(arxRow);
      }

      const arFit = fitRidgeOLS(xRestricted, yTarget);
      const arxFit = fitRidgeOLS(xUnrestricted, yTarget);
      const deltaR2 = Math.max(0, arxFit.r2 - arFit.r2);
      const df2 = yTarget.length - (1 + 2 * pOrder);
      const fStat =
        df2 > 0 && arxFit.sse > 1e-10 && arFit.sse > arxFit.sse
          ? ((arFit.sse - arxFit.sse) / pOrder) / (arxFit.sse / df2)
          : 0;

      if ((Math.abs(bestCorr) >= 0.45 && deltaR2 >= 0.06) || fStat >= 3.2) {
        const confidence: CausalEdge['confidence'] =
          fStat >= 6.0 && deltaR2 >= 0.15
            ? 'high'
            : fStat >= 3.0 || Math.abs(bestCorr) >= 0.65
              ? 'medium'
              : 'low';

        edges.push({
          sourceSeries: src.name,
          sourceMetric: src.metricKey,
          targetSeries: dst.name,
          targetMetric: dst.metricKey,
          optimalLag: bestLag,
          correlation: Math.round(bestCorr * 1000) / 1000,
          deltaR2: Math.round(deltaR2 * 1000) / 1000,
          fStat: Math.round(fStat * 100) / 100,
          confidence,
        });

        const prev = outgoingScores.get(src.id) ?? {
          seriesName: src.name,
          metricKey: src.metricKey,
          score: 0,
        };
        prev.score += deltaR2 * Math.max(1, Math.log1p(fStat));
        outgoingScores.set(src.id, prev);
      }
    }
  }

  edges.sort((a, b) => b.fStat - a.fStat || Math.abs(b.correlation) - Math.abs(a.correlation));

  let primaryDriver: ClientAiAnalysisReport['primaryDriver'] = null;
  for (const item of outgoingScores.values()) {
    if (!primaryDriver || item.score > primaryDriver.outgoingScore) {
      primaryDriver = {
        seriesName: item.seriesName,
        metricKey: item.metricKey,
        outgoingScore: Math.round(item.score * 1000) / 1000,
      };
    }
  }

  return { edges: edges.slice(0, 12), primaryDriver };
}

/**
 * Stage 4: Grid-Optimized Holt Double Exponential Smoothing with 95% Prediction Intervals
 * and Time-to-SLA-Breach ETA estimation.
 */
export function forecastHoltLinear(
  series: TelemetrySeries,
  horizon = 6,
  threshold: number | null = null
): SeriesForecast | null {
  const pts = series.points;
  if (pts.length < 4) {
    return null;
  }

  const values = pts.map((p) => p.value);
  const alphas = [0.2, 0.4, 0.6, 0.8];
  const betas = [0.1, 0.25, 0.4];

  let bestAlpha = 0.4;
  let bestBeta = 0.25;
  let bestRmse = Infinity;
  let bestLevel = values[0];
  let bestTrend = values[1] - values[0];
  let bestResiduals: number[] = [];

  for (const alpha of alphas) {
    for (const beta of betas) {
      let level = values[0];
      let trend = values[1] - values[0];
      const residuals: number[] = [];
      let sqErr = 0;

      for (let i = 1; i < values.length; i++) {
        const forecastOne = level + trend;
        const err = values[i] - forecastOne;
        residuals.push(err);
        sqErr += err * err;

        const nextLevel = alpha * values[i] + (1 - alpha) * (level + trend);
        const nextTrend = beta * (nextLevel - level) + (1 - beta) * trend;
        level = nextLevel;
        trend = nextTrend;
      }

      const rmse = Math.sqrt(sqErr / Math.max(1, values.length - 1));
      if (rmse < bestRmse) {
        bestRmse = rmse;
        bestAlpha = alpha;
        bestBeta = beta;
        bestLevel = level;
        bestTrend = trend;
        bestResiduals = residuals;
      }
    }
  }

  const residStd = Math.max(stddev(bestResiduals), bestRmse, 1e-4);
  const stepMs = estimateStepMs(pts);
  const lastTimeMs = pts[pts.length - 1].timeMs;
  const lastVal = values[values.length - 1];
  const alreadyBreached = threshold !== null && lastVal >= threshold;
  let slaBreachEtaMinutes: number | null = alreadyBreached ? 0 : null;

  const forecastPoints: ForecastPoint[] = [];
  for (let h = 1; h <= horizon; h++) {
    const rawPoint = bestLevel + h * bestTrend;
    const boundedPoint =
      series.unit === '%' ? Math.min(100, Math.max(0, rawPoint)) : Math.max(0, rawPoint);
    const margin = 1.96 * residStd * Math.sqrt(h);
    const lower95 = Math.max(0, boundedPoint - margin);
    const upper95 = series.unit === '%' ? Math.min(100, boundedPoint + margin) : boundedPoint + margin;
    const tMs = lastTimeMs + h * stepMs;

    if (slaBreachEtaMinutes === null && threshold !== null && boundedPoint >= threshold) {
      slaBreachEtaMinutes = Math.round(((h * stepMs) / 60000) * 10) / 10;
    }

    forecastPoints.push({
      timeMs: tMs,
      point: Math.round(boundedPoint * 100) / 100,
      lower95: Math.round(lower95 * 100) / 100,
      upper95: Math.round(upper95 * 100) / 100,
    });
  }

  return {
    seriesId: series.id,
    seriesName: series.name,
    metricKey: series.metricKey,
    unit: series.unit,
    alpha: bestAlpha,
    beta: bestBeta,
    rmse: Math.round(bestRmse * 100) / 100,
    trendSlopePerStep: Math.round(bestTrend * 1000) / 1000,
    threshold,
    alreadyBreached,
    slaBreachEtaMinutes,
    points: forecastPoints,
  };
}

function estimateStepMs(pts: TelemetryPoint[]): number {
  if (pts.length < 2) {
    return 60000;
  }
  const diffs: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const d = pts[i].timeMs - pts[i - 1].timeMs;
    if (d > 0) {
      diffs.push(d);
    }
  }
  if (diffs.length === 0) {
    return 60000;
  }
  diffs.sort((a, b) => a - b);
  return median(diffs);
}

function resolveMetricThreshold(key: MetricKey, options: OpsPulsePanelOptions): number | null {
  if (key === 'cpu_usage') {
    return options.cpuWarningThreshold;
  }
  if (key === 'memory_usage') {
    return options.memoryWarningThreshold;
  }
  if (key === 'error_rate') {
    return options.errorRateThreshold;
  }
  if (key === 'api_latency') {
    return 180;
  }
  return null;
}

/**
 * Runs the full 4-stage Client-Side Causal-Pulse AI pipeline directly on Grafana telemetry.
 */
export function runClientSideAiAnalysis(
  telemetry: ExtractedTelemetry,
  options: OpsPulsePanelOptions
): ClientAiAnalysisReport {
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const sensitivity = options.anomalySensitivity ?? 2.5;
  const horizon = options.forecastHorizon ?? 6;

  const anomalies: EnsembleAnomalyPoint[] = [];
  const changepoints: ChangepointEvent[] = [];
  const forecasts: SeriesForecast[] = [];

  for (const s of telemetry.series) {
    if (s.points.length === 0) {
      continue;
    }
    anomalies.push(...detectEnsembleAnomalies(s, sensitivity));
    changepoints.push(...detectChangepoints(s));
    const fc = forecastHoltLinear(s, horizon, resolveMetricThreshold(s.metricKey, options));
    if (fc) {
      forecasts.push(fc);
    }
  }

  anomalies.sort((a, b) => b.consensusScore - a.consensusScore || Math.abs(b.modifiedZScore) - Math.abs(a.modifiedZScore));
  changepoints.sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct));

  const causal = inferCausalGraph(telemetry.series, 3);

  const criticalAnomalies = anomalies.filter((a) => a.severity === 'critical').length;
  const upcomingBreaches = forecasts.filter((f) => f.slaBreachEtaMinutes !== null).length;
  const activeIncidents = telemetry.overview.activeIncidents;
  const compositeRiskScore = Math.min(
    100,
    Math.round(
      criticalAnomalies * 14 +
        anomalies.length * 4 +
        changepoints.length * 7 +
        upcomingBreaches * 12 +
        activeIncidents * 15
    )
  );

  const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const computeMs = Math.max(1, Math.round((endMs - startMs) * 10) / 10);

  const severity =
    compositeRiskScore >= 70 || criticalAnomalies > 0 || activeIncidents > 0
      ? 'critical'
      : compositeRiskScore >= 40 || upcomingBreaches > 0
        ? 'high'
        : anomalies.length > 0 || changepoints.length > 0
          ? 'medium'
          : 'normal';

  const topDriver = causal.primaryDriver
    ? `${causal.primaryDriver.seriesName} (outgoing causal score ${causal.primaryDriver.outgoingScore})`
    : 'No multi-metric causal propagation detected';

  const summary =
    `In-browser Causal-Pulse AI scanned ${telemetry.series.length} Grafana series in ${computeMs} ms: ` +
    `flagged ${anomalies.length} ensemble anomalies (MAD+EWMA+IQR), ${changepoints.length} CUSUM regime shifts, ` +
    `and ${causal.edges.length} Granger lead-lag causal links (primary driver: ${topDriver}).`;

  const asAiResponse: AiAnalysisResponse = {
    analysis: {
      incidentSummary: summary,
      severity,
      measuredFindings: telemetry.kpis
        .filter((k) => k.value !== null)
        .map((k) => ({
          metric: k.label,
          observation: `Latest ${k.value?.toFixed(2)}${k.unit} (avg ${k.avg?.toFixed(2)}${k.unit}, max ${k.max?.toFixed(2)}${k.unit})`,
          thresholdBreached: k.status === 'warning' || k.status === 'critical',
        })),
      detectedAnomalies: anomalies.slice(0, 6).map((a) => ({
        metric: a.seriesName,
        description: `${a.methods.join('+')} consensus ${Math.round(a.consensusScore * 100)}% (mod-Z=${a.modifiedZScore})`,
        evidence: `${a.value.toFixed(2)}${a.unit} at ${new Date(a.timeMs).toISOString()}`,
        severity: a.severity,
      })),
      possibleRootCauses: causal.edges.slice(0, 4).map((edge) => ({
        hypothesis: `${edge.sourceSeries} leads ${edge.targetSeries} by ${edge.optimalLag} step(s) (r=${edge.correlation})`,
        confidence: edge.confidence,
        supportingEvidence: `Granger ARX ΔR²=${edge.deltaR2}, F=${edge.fStat}`,
        verificationStep: `Inspect ${edge.sourceSeries} saturation and downstream queue backpressure to ${edge.targetSeries}.`,
        confirmed: false,
      })),
      recommendedActions: forecasts
        .filter((f) => f.slaBreachEtaMinutes !== null)
        .slice(0, 4)
        .map((fc) => ({
          priority: fc.alreadyBreached ? 'immediate' : 'short_term',
          action: fc.alreadyBreached
            ? `Mitigate ${fc.seriesName} currently exceeding ${fc.threshold}${fc.unit}`
            : `Pre-scale ${fc.seriesName} before projected SLA breach in ~${fc.slaBreachEtaMinutes} min`,
          rationale: `Holt linear forecast slope ${fc.trendSlopePerStep >= 0 ? '+' : ''}${fc.trendSlopePerStep}${fc.unit}/step (RMSE ${fc.rmse})`,
        })),
      riskAssessment: {
        overallRisk: severity === 'normal' ? 'low' : severity,
        impactScope: causal.primaryDriver ? causal.primaryDriver.seriesName : `${telemetry.services.length} services`,
        trend: forecasts.some((f) => f.trendSlopePerStep > 0.4) ? 'degrading' : 'stable',
        dataCompleteness: telemetry.hasTimeSeries ? 'complete' : 'limited',
      },
      limitations: [
        'Client-side Causal-Pulse AI operates strictly on Grafana PanelData series in browser memory.',
        'Granger lead-lag causality reflects statistical temporal precedence rather than proven randomized causality.',
      ],
    },
    meta: {
      provider: 'opspulse-client-ai',
      model: 'causal-pulse-v1 (in-browser JS)',
      isRealLlm: false,
      isClientSideAi: true,
      analyzedAt: new Date().toISOString(),
      latencyMs: computeMs,
      fallbackUsed: false,
    },
  };

  return {
    anomalies,
    changepoints,
    causalEdges: causal.edges,
    primaryDriver: causal.primaryDriver,
    forecasts,
    compositeRiskScore,
    computeMs,
    asAiResponse,
  };
}

function computeClassificationMetrics(predictedIdx: Set<number>, truthIdx: Set<number>): BenchmarkMetrics {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const idx of predictedIdx) {
    if (truthIdx.has(idx)) {
      tp += 1;
    } else {
      fp += 1;
    }
  }
  for (const idx of truthIdx) {
    if (!predictedIdx.has(idx)) {
      fn += 1;
    }
  }
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    precision: Math.round(precision * 1000) / 1000,
    recall: Math.round(recall * 1000) / 1000,
    f1: Math.round(f1 * 1000) / 1000,
  };
}

/**
 * Reproducible synthetic evaluation suite comparing Ensemble MAD+EWMA+IQR vs.
 * Standard Z-Score vs. Static Threshold, plus Granger lag recovery and Holt RMSE.
 */
export function runClientAiBenchmark(): ClientAiBenchmarkReport {
  const baseMs = Date.parse('2026-11-10T10:00:00Z');
  const n = 48;
  const truthIndices = new Set([14, 29, 41]);
  const xPoints: TelemetryPoint[] = [];
  const yPoints: TelemetryPoint[] = [];

  for (let t = 0; t < n; t++) {
    const timeMs = baseMs + t * 60000;
    const regimeShift = t >= 24 ? 12 : 0;
    const seasonal = Math.sin(t / 4) * 2.5;
    let xVal = 42 + regimeShift + seasonal;
    if (truthIndices.has(t)) {
      xVal += 28; // planted anomaly spikes
    }
    xPoints.push({ timeMs, value: Math.round(xVal * 100) / 100 });
  }

  for (let t = 0; t < n; t++) {
    const timeMs = baseMs + t * 60000;
    const laggedX = t >= 1 ? xPoints[t - 1].value : xPoints[0].value;
    const yVal = 30 + 0.85 * laggedX + Math.cos(t / 5) * 1.2;
    yPoints.push({ timeMs, value: Math.round(yVal * 100) / 100 });
  }

  const xSeries: TelemetrySeries = {
    id: 'bench:x',
    name: 'cpu_usage',
    metricKey: 'cpu_usage',
    service: 'bench',
    unit: '%',
    points: xPoints,
    latest: xPoints[n - 1].value,
    previous: xPoints[n - 2].value,
    min: Math.min(...xPoints.map((p) => p.value)),
    max: Math.max(...xPoints.map((p) => p.value)),
    avg: mean(xPoints.map((p) => p.value)),
  };

  const ySeries: TelemetrySeries = {
    id: 'bench:y',
    name: 'api_latency',
    metricKey: 'api_latency',
    service: 'bench',
    unit: 'ms',
    points: yPoints,
    latest: yPoints[n - 1].value,
    previous: yPoints[n - 2].value,
    min: Math.min(...yPoints.map((p) => p.value)),
    max: Math.max(...yPoints.map((p) => p.value)),
    avg: mean(yPoints.map((p) => p.value)),
  };

  const timeToIndex = new Map(xPoints.map((p, idx) => [p.timeMs, idx]));
  const ensembleFound = detectEnsembleAnomalies(xSeries, 2.5);
  const ensembleIdx = new Set(
    ensembleFound.map((a) => timeToIndex.get(a.timeMs)).filter((v): v is number => v !== undefined)
  );

  // Baseline 1: Standard Z-score (threshold 2.5)
  const vals = xPoints.map((p) => p.value);
  const m = mean(vals);
  const sd = Math.max(stddev(vals, m), 1e-6);
  const zIdx = new Set<number>();
  vals.forEach((v, idx) => {
    if (Math.abs((v - m) / sd) >= 2.5) {
      zIdx.add(idx);
    }
  });

  // Baseline 2: Static threshold >= 75
  const staticIdx = new Set<number>();
  vals.forEach((v, idx) => {
    if (v >= 75) {
      staticIdx.add(idx);
    }
  });

  const causal = inferCausalGraph([xSeries, ySeries], 3);
  const topEdge = causal.edges.find((e) => e.sourceMetric === 'cpu_usage' && e.targetMetric === 'api_latency');
  const cps = detectChangepoints(xSeries);
  const closestCpErr = cps.length > 0 ? Math.min(...cps.map((c) => Math.abs(c.index - 24))) : 99;
  const fc = forecastHoltLinear(xSeries, 6, 75);

  return {
    ensemble: computeClassificationMetrics(ensembleIdx, truthIndices),
    standardZScore: computeClassificationMetrics(zIdx, truthIndices),
    staticThreshold: computeClassificationMetrics(staticIdx, truthIndices),
    causalDirectionRecovered: Boolean(topEdge && topEdge.optimalLag === 1),
    discoveredCausalLag: topEdge?.optimalLag ?? -1,
    changepointErrorSteps: closestCpErr,
    holtRmse: fc?.rmse ?? 0,
  };
}
