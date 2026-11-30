import { DataFrame, FieldType, PanelData } from '@grafana/data';
import {
  CausalAnomaly,
  CausalLink,
  CausalShift,
  ForecastResult,
  GenericSeries,
  SeriesPoint,
} from '../types';

function toNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return v;
  }
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toMs(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return v < 1e12 ? v * 1000 : v;
  }
  if (v instanceof Date) {
    return v.getTime();
  }
  if (typeof v === 'string' && v.trim() !== '') {
    const p = Date.parse(v);
    return Number.isNaN(p) ? null : p;
  }
  return null;
}

function mean(arr: number[]): number {
  return arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stddev(arr: number[]): number {
  if (arr.length < 2) {
    return 0;
  }
  const m = mean(arr);
  return Math.sqrt(arr.reduce((acc, v) => acc + (v - m) * (v - m), 0) / arr.length);
}

function median(sorted: number[]): number {
  if (sorted.length === 0) {
    return 0;
  }
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Extracts numeric time-series from ANY Grafana DataFrame (OpsPulse DS, TestData DB, Prometheus, etc.).
 */
export function extractGenericSeries(data: PanelData, loadMultiplier = 1): GenericSeries[] {
  const frames: DataFrame[] = data.series ?? [];
  const result: GenericSeries[] = [];

  for (let fIdx = 0; fIdx < frames.length; fIdx++) {
    const frame = frames[fIdx];
    if (!frame || frame.length === 0) {
      continue;
    }

    const customKind = frame.meta?.custom?.opspulseKind;
    if (customKind === 'services' || customKind === 'incidents' || customKind === 'overview') {
      continue;
    }

    const timeField = frame.fields.find(
      (f) => f.type === FieldType.time || f.name.toLowerCase() === 'time' || f.name.toLowerCase() === 'timestamp'
    );
    if (!timeField) {
      continue;
    }

    const numFields = frame.fields.filter((f) => f !== timeField && f.type === FieldType.number);
    for (let nIdx = 0; nIdx < numFields.length; nIdx++) {
      const nf = numFields[nIdx];
      const pts: SeriesPoint[] = [];
      for (let row = 0; row < frame.length; row++) {
        const t = toMs(timeField.values[row]);
        const v = toNum(nf.values[row]);
        if (t !== null && v !== null) {
          pts.push({ timeMs: t, value: Math.round(v * loadMultiplier * 1000) / 1000 });
        }
      }
      if (pts.length < 2) {
        continue;
      }
      pts.sort((a, b) => a.timeMs - b.timeMs);
      const vals = pts.map((p) => p.value);
      const name =
        nf.config?.displayNameFromDS ||
        nf.config?.displayName ||
        nf.labels?.metric ||
        (nf.name !== 'Value' ? nf.name : frame.name) ||
        `Series ${result.length + 1}`;
      const unit = nf.config?.unit === 'percent' ? '%' : nf.config?.unit === 'reqps' ? 'req/s' : nf.config?.unit || '';

      result.push({
        id: `${frame.refId || fIdx}:${name}:${nIdx}`,
        name,
        unit,
        points: pts,
        min: Math.min(...vals),
        max: Math.max(...vals),
        avg: mean(vals),
        latest: vals[vals.length - 1],
      });
    }
  }

  return result;
}

export function detectAnomalies(series: GenericSeries, sensitivity = 2.5): CausalAnomaly[] {
  const pts = series.points;
  if (pts.length < 5) {
    return [];
  }
  const vals = pts.map((p) => p.value);
  const sorted = [...vals].sort((a, b) => a - b);
  const med = median(sorted);
  const mad = median(vals.map((v) => Math.abs(v - med)).sort((a, b) => a - b));
  const scale = mad > 1e-9 ? mad / 0.6745 : Math.max(stddev(vals), 1e-6);

  let ewma = vals[0];
  const res: number[] = [];
  for (const v of vals) {
    res.push(v - ewma);
    ewma = 0.25 * v + 0.75 * ewma;
  }
  const resStd = Math.max(stddev(res), 1e-6);

  const out: CausalAnomaly[] = [];
  for (let i = 0; i < pts.length; i++) {
    const modZ = (vals[i] - med) / scale;
    const ewmaZ = Math.abs(res[i]) / resStd;
    let consensus = 0;
    if (Math.abs(modZ) >= sensitivity) {
      consensus += 0.55;
    }
    if (ewmaZ >= sensitivity * 0.95) {
      consensus += 0.45;
    }
    if (consensus >= 0.55) {
      out.push({
        timeMs: pts[i].timeMs,
        value: vals[i],
        modifiedZ: Math.round(modZ * 100) / 100,
        consensus: Math.round(consensus * 100) / 100,
      });
    }
  }
  return out;
}

export function detectRegimeShifts(series: GenericSeries): CausalShift[] {
  const pts = series.points;
  if (pts.length < 8) {
    return [];
  }
  const vals = pts.map((p) => p.value);
  let target = mean(vals.slice(0, Math.max(4, Math.floor(vals.length * 0.35))));
  const sig = Math.max(stddev(vals), 1e-4);
  const k = 0.5 * sig;
  const h = 4.0 * sig;
  let sp = 0;
  let sn = 0;
  let last = -5;
  const shifts: CausalShift[] = [];

  for (let i = 1; i < pts.length; i++) {
    sp = Math.max(0, sp + (vals[i] - target - k));
    sn = Math.max(0, sn + (target - vals[i] - k));
    if ((sp > h || sn > h) && i - last >= 4 && i < pts.length - 1) {
      const preMean = mean(vals.slice(Math.max(0, i - 4), i));
      const postMean = mean(vals.slice(i, Math.min(vals.length, i + 4)));
      const deltaPct = preMean !== 0 ? ((postMean - preMean) / Math.abs(preMean)) * 100 : 0;
      shifts.push({
        timeMs: pts[i].timeMs,
        direction: sp >= sn ? 'upward' : 'downward',
        preMean: Math.round(preMean * 100) / 100,
        postMean: Math.round(postMean * 100) / 100,
        deltaPct: Math.round(deltaPct * 10) / 10,
      });
      target = postMean;
      sp = 0;
      sn = 0;
      last = i;
    }
  }
  return shifts;
}

function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, idx) => [...row, b[idx]]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) {
      if (Math.abs(M[r][c]) > Math.abs(M[pivot][c])) {
        pivot = r;
      }
    }
    if (Math.abs(M[pivot][c]) < 1e-10) {
      return null;
    }
    [M[c], M[pivot]] = [M[pivot], M[c]];
    const div = M[c][c];
    for (let j = c; j <= n; j++) {
      M[c][j] /= div;
    }
    for (let r = 0; r < n; r++) {
      if (r !== c) {
        const f = M[r][c];
        for (let j = c; j <= n; j++) {
          M[r][j] -= f * M[c][j];
        }
      }
    }
  }
  return M.map((row) => row[n]);
}

function ridgeOls(X: number[][], y: number[]): { sse: number; r2: number } {
  const n = y.length;
  const p = X[0]?.length ?? 0;
  if (n <= p || p === 0) {
    return { sse: Infinity, r2: 0 };
  }
  const XtX = Array.from({ length: p }, () => Array(p).fill(0));
  const Xty = Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      Xty[j] += X[i][j] * y[i];
      for (let k = 0; k < p; k++) {
        XtX[j][k] += X[i][j] * X[i][k];
      }
    }
  }
  for (let j = 1; j < p; j++) {
    XtX[j][j] += 1e-4;
  }
  const beta = solveLinear(XtX, Xty);
  if (!beta) {
    return { sse: Infinity, r2: 0 };
  }
  const ym = mean(y);
  let sse = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    let pred = 0;
    for (let j = 0; j < p; j++) {
      pred += X[i][j] * beta[j];
    }
    sse += (y[i] - pred) ** 2;
    sst += (y[i] - ym) ** 2;
  }
  return { sse, r2: sst > 1e-12 ? Math.max(0, 1 - sse / sst) : 0 };
}

function lagCorr(x: number[], y: number[], lag: number): number {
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

export function inferCausalMatrix(seriesList: GenericSeries[], maxLag = 3): CausalLink[] {
  const cands = seriesList.filter((s) => s.points.length >= 10).slice(0, 6);
  if (cands.length < 2) {
    return [];
  }
  const links: CausalLink[] = [];
  for (let i = 0; i < cands.length; i++) {
    for (let j = 0; j < cands.length; j++) {
      if (i === j) {
        continue;
      }
      const n = Math.min(cands[i].points.length, cands[j].points.length);
      if (n < maxLag + 6) {
        continue;
      }
      const xv = cands[i].points.slice(-n).map((p) => p.value);
      const yv = cands[j].points.slice(-n).map((p) => p.value);
      if (stddev(xv) < 1e-6 || stddev(yv) < 1e-6) {
        continue;
      }

      let bestLag = 1;
      let bestCorr = 0;
      for (let lag = 1; lag <= maxLag; lag++) {
        const r = lagCorr(xv, yv, lag);
        if (Math.abs(r) > Math.abs(bestCorr)) {
          bestCorr = r;
          bestLag = lag;
        }
      }

      const pOrder = 2;
      const yt: number[] = [];
      const xr: number[][] = [];
      const xu: number[][] = [];
      for (let t = pOrder; t < n; t++) {
        yt.push(yv[t]);
        xr.push([1, yv[t - 1], yv[t - 2]]);
        xu.push([1, yv[t - 1], yv[t - 2], xv[t - 1], xv[t - 2]]);
      }
      const ar = ridgeOls(xr, yt);
      const arx = ridgeOls(xu, yt);
      const deltaR2 = Math.max(0, arx.r2 - ar.r2);
      const df2 = yt.length - 5;
      const fStat =
        df2 > 0 && arx.sse > 1e-10 && ar.sse > arx.sse ? ((ar.sse - arx.sse) / pOrder) / (arx.sse / df2) : 0;

      if ((Math.abs(bestCorr) >= 0.45 && deltaR2 >= 0.06) || fStat >= 3.0) {
        links.push({
          source: cands[i].name,
          target: cands[j].name,
          lag: bestLag,
          correlation: Math.round(bestCorr * 1000) / 1000,
          deltaR2: Math.round(deltaR2 * 1000) / 1000,
          fStat: Math.round(fStat * 100) / 100,
          confidence: fStat >= 6.0 && deltaR2 >= 0.15 ? 'high' : fStat >= 3.0 ? 'medium' : 'low',
        });
      }
    }
  }
  return links.sort((a, b) => b.fStat - a.fStat);
}

export function runHoltForecast(
  series: GenericSeries,
  horizon = 6,
  threshold = 75
): ForecastResult | null {
  const pts = series.points;
  if (pts.length < 4) {
    return null;
  }
  const vals = pts.map((p) => p.value);
  let bestAlpha = 0.4;
  let bestBeta = 0.25;
  let bestRmse = Infinity;
  let bestLevel = vals[0];
  let bestTrend = vals[1] - vals[0];
  let bestRes: number[] = [];

  for (const alpha of [0.2, 0.4, 0.6, 0.8]) {
    for (const beta of [0.1, 0.25, 0.4]) {
      let level = vals[0];
      let trend = vals[1] - vals[0];
      const res: number[] = [];
      let sse = 0;
      for (let i = 1; i < vals.length; i++) {
        const err = vals[i] - (level + trend);
        res.push(err);
        sse += err * err;
        const nl = alpha * vals[i] + (1 - alpha) * (level + trend);
        const nt = beta * (nl - level) + (1 - beta) * trend;
        level = nl;
        trend = nt;
      }
      const rmse = Math.sqrt(sse / Math.max(1, vals.length - 1));
      if (rmse < bestRmse) {
        bestRmse = rmse;
        bestAlpha = alpha;
        bestBeta = beta;
        bestLevel = level;
        bestTrend = trend;
        bestRes = res;
      }
    }
  }

  const residStd = Math.max(stddev(bestRes), bestRmse, 1e-4);
  const diffs: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const d = pts[i].timeMs - pts[i - 1].timeMs;
    if (d > 0) {
      diffs.push(d);
    }
  }
  diffs.sort((a, b) => a - b);
  const stepMs = diffs.length > 0 ? median(diffs) : 60000;
  const lastTime = pts[pts.length - 1].timeMs;
  const alreadyBreached = vals[vals.length - 1] >= threshold;
  let breachEtaMinutes: number | null = alreadyBreached ? 0 : null;

  const points = [];
  for (let h = 1; h <= horizon; h++) {
    const raw = bestLevel + h * bestTrend;
    const point = series.unit === '%' ? Math.min(100, Math.max(0, raw)) : Math.max(0, raw);
    const margin = 1.96 * residStd * Math.sqrt(h);
    const lower95 = Math.max(0, point - margin);
    const upper95 = series.unit === '%' ? Math.min(100, point + margin) : point + margin;
    if (breachEtaMinutes === null && point >= threshold) {
      breachEtaMinutes = Math.round(((h * stepMs) / 60000) * 10) / 10;
    }
    points.push({
      timeMs: lastTime + h * stepMs,
      point: Math.round(point * 100) / 100,
      lower95: Math.round(lower95 * 100) / 100,
      upper95: Math.round(upper95 * 100) / 100,
    });
  }

  return {
    alpha: bestAlpha,
    beta: bestBeta,
    rmse: Math.round(bestRmse * 100) / 100,
    slopePerStep: Math.round(bestTrend * 1000) / 1000,
    breachEtaMinutes,
    alreadyBreached,
    points,
  };
}
