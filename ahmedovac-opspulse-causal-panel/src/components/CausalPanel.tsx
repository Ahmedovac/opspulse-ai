import React, { useMemo, useState } from 'react';
import { LoadingState, PanelProps } from '@grafana/data';
import { PanelDataErrorView } from '@grafana/runtime';
import { useTheme2 } from '@grafana/ui';
import { DEVELOPER_ATTRIBUTION } from '../constants';
import { CausalPanelOptions } from '../types';
import {
  detectAnomalies,
  detectRegimeShifts,
  extractGenericSeries,
  inferCausalMatrix,
  runHoltForecast,
} from '../utils/causalEngine';

interface Props extends PanelProps<CausalPanelOptions> {}

export const CausalPanel: React.FC<Props> = ({ options, data, width, height, fieldConfig, id }) => {
  const theme = useTheme2();
  const accent = options.accentColor || '#a78bfa';
  const baseSensitivity = options.anomalySensitivity ?? 2.5;
  const horizon = options.forecastHorizon ?? 6;
  const threshold = options.warningThreshold ?? 75;
  const showCausalMatrix = options.showCausalMatrix ?? true;
  const showForecastStudio = options.showForecastStudio ?? true;
  const showWhatIfSimulator = options.showWhatIfSimulator ?? true;

  const [selectedIdx, setSelectedIdx] = useState(0);
  const [loadMultiplier, setLoadMultiplier] = useState(1.0);
  const [sensitivityOverride, setSensitivityOverride] = useState<number | null>(null);

  const effectiveSensitivity = sensitivityOverride ?? baseSensitivity;

  const seriesList = useMemo(
    () => extractGenericSeries(data, loadMultiplier),
    [data, loadMultiplier]
  );

  const activeSeries = seriesList[Math.min(selectedIdx, Math.max(0, seriesList.length - 1))] ?? null;

  const anomalies = useMemo(
    () => (activeSeries ? detectAnomalies(activeSeries, effectiveSensitivity) : []),
    [activeSeries, effectiveSensitivity]
  );

  const shifts = useMemo(
    () => (activeSeries ? detectRegimeShifts(activeSeries) : []),
    [activeSeries]
  );

  const forecast = useMemo(
    () => (activeSeries ? runHoltForecast(activeSeries, horizon, threshold) : null),
    [activeSeries, horizon, threshold]
  );

  const causalLinks = useMemo(
    () => inferCausalMatrix(seriesList, 3),
    [seriesList]
  );

  const bg = theme.isDark ? '#0b1018' : theme.colors.background.canvas;
  const cardBg = theme.isDark ? '#121925' : theme.colors.background.primary;
  const border = theme.isDark ? 'rgba(148, 163, 184, 0.18)' : theme.colors.border.weak;

  if (data.state === LoadingState.Error && seriesList.length === 0) {
    return <PanelDataErrorView fieldConfig={fieldConfig} panelId={id} data={data} />;
  }

  if (data.state === LoadingState.Loading && seriesList.length === 0) {
    return (
      <div
        data-testid="causal-loading-state"
        style={{
          width,
          height,
          padding: 16,
          background: bg,
          color: theme.colors.text.primary,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        <div>Analyzing Grafana DataFrames with Client-Side Causal-Pulse AI…</div>
        <div style={{ fontSize: 11, opacity: 0.75 }} data-testid="developer-attribution">
          {DEVELOPER_ATTRIBUTION}
        </div>
      </div>
    );
  }

  if (seriesList.length === 0 || !activeSeries) {
    return <PanelDataErrorView fieldConfig={fieldConfig} panelId={id} data={data} />;
  }

  // SVG chart bounds
  const svgW = 760;
  const svgH = 220;
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const allTimes = [
    ...activeSeries.points.map((p) => p.timeMs),
    ...(forecast?.points.map((p) => p.timeMs) ?? []),
  ];
  const allVals = [
    ...activeSeries.points.map((p) => p.value),
    ...(forecast?.points.flatMap((p) => [p.lower95, p.upper95]) ?? []),
    threshold,
  ];
  const minT = Math.min(...allTimes);
  const maxT = Math.max(...allTimes, minT + 60000);
  const minV = Math.max(0, Math.min(...allVals) * 0.9);
  const maxV = Math.max(...allVals, minV + 10) * 1.08;

  const toX = (t: number) => padL + ((t - minT) / (maxT - minT)) * plotW;
  const toY = (v: number) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;

  const obsPath = activeSeries.points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${toX(p.timeMs).toFixed(1)},${toY(p.value).toFixed(1)}`)
    .join(' ');

  const lastObs = activeSeries.points[activeSeries.points.length - 1];
  const forecastPath =
    forecast && forecast.points.length > 0
      ? [
          `M${toX(lastObs.timeMs).toFixed(1)},${toY(lastObs.value).toFixed(1)}`,
          ...forecast.points.map((fp) => `L${toX(fp.timeMs).toFixed(1)},${toY(fp.point).toFixed(1)}`),
        ].join(' ')
      : '';

  const conePoly =
    forecast && forecast.points.length > 0
      ? [
          `${toX(lastObs.timeMs).toFixed(1)},${toY(lastObs.value).toFixed(1)}`,
          ...forecast.points.map((fp) => `${toX(fp.timeMs).toFixed(1)},${toY(fp.upper95).toFixed(1)}`),
          ...forecast.points
            .slice()
            .reverse()
            .map((fp) => `${toX(fp.timeMs).toFixed(1)},${toY(fp.lower95).toFixed(1)}`),
        ].join(' ')
      : '';

  return (
    <div
      data-testid="opspulse-causal-panel-root"
      style={{
        width,
        height,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: 14,
        background: bg,
        color: theme.colors.text.primary,
        overflowY: 'auto',
        boxSizing: 'border-box',
      }}
    >
      {/* Top Studio Header */}
      <div
        style={{
          background: cardBg,
          border: `1px solid ${border}`,
          borderLeft: `4px solid ${accent}`,
          borderRadius: 10,
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>OpsPulse AI Causal & Forecast Studio</div>
          <div style={{ fontSize: 11, opacity: 0.75 }}>
            100% Client-Side Browser ML · Granger Lead-Lag Inference · Holt-Winters Forecasting · MAD+EWMA
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {seriesList.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              style={{
                background: idx === selectedIdx ? accent : 'rgba(148, 163, 184, 0.14)',
                color: idx === selectedIdx ? '#06101b' : '#e2e8f0',
                border: `1px solid ${border}`,
                borderRadius: 6,
                padding: '4px 9px',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {s.name}
            </button>
          ))}
        </div>
      </div>

      {/* What-If Simulator */}
      {showWhatIfSimulator && (
        <div
          data-testid="what-if-simulator"
          style={{
            background: cardBg,
            border: `1px solid ${border}`,
            borderRadius: 10,
            padding: '10px 14px',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 18,
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12 }}>
            <span>What-If Load Multiplier: <strong>{loadMultiplier.toFixed(2)}x</strong></span>
            <input
              aria-label="What-If Load Multiplier"
              data-testid="what-if-load-slider"
              type="range"
              min="0.5"
              max="2.0"
              step="0.05"
              value={loadMultiplier}
              onChange={(e) => setLoadMultiplier(parseFloat(e.target.value))}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12 }}>
            <span>Anomaly Sensitivity: <strong>{effectiveSensitivity.toFixed(1)}σ</strong></span>
            <input
              aria-label="Anomaly Sensitivity"
              data-testid="sensitivity-slider"
              type="range"
              min="1.5"
              max="4.0"
              step="0.1"
              value={effectiveSensitivity}
              onChange={(e) => setSensitivityOverride(parseFloat(e.target.value))}
            />
          </label>

          <div style={{ display: 'flex', gap: 8, fontSize: 11.5 }}>
            <span data-testid="causal-anomaly-badge" style={{ color: '#fcd34d', fontWeight: 700 }}>
              Anomalies: {anomalies.length}
            </span>
            <span>·</span>
            <span style={{ color: '#7dd3fc', fontWeight: 700 }}>Regime Shifts: {shifts.length}</span>
            <span>·</span>
            <span data-testid="breach-eta-badge" style={{ color: forecast?.breachEtaMinutes !== null ? '#fca5a5' : '#86efac', fontWeight: 700 }}>
              {forecast?.breachEtaMinutes === 0
                ? 'SLA Breached NOW'
                : forecast?.breachEtaMinutes !== null && forecast?.breachEtaMinutes !== undefined
                  ? `Breach ETA: ~${forecast.breachEtaMinutes}m`
                  : 'No SLA Breach Projected'}
            </span>
          </div>
        </div>
      )}

      {/* Forecast SVG Studio */}
      {showForecastStudio && (
        <div
          data-testid="forecast-studio-chart"
          style={{
            background: cardBg,
            border: `1px solid ${border}`,
            borderRadius: 10,
            padding: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <strong style={{ fontSize: 12.5 }}>
              Holt Linear Forecast & 95% Prediction Band — {activeSeries.name}
            </strong>
            <span style={{ fontSize: 11, opacity: 0.78 }}>
              {forecast
                ? `α=${forecast.alpha} β=${forecast.beta} · RMSE=${forecast.rmse} · Slope=${forecast.slopePerStep >= 0 ? '+' : ''}${forecast.slopePerStep}${activeSeries.unit}/step`
                : 'Need ≥4 points for Holt forecast'}
            </span>
          </div>

          <svg viewBox={`0 0 ${svgW} ${svgH}`} style={{ width: '100%', height: 'auto', maxHeight: 240, display: 'block' }}>
            <line
              x1={padL}
              y1={toY(threshold)}
              x2={svgW - padR}
              y2={toY(threshold)}
              stroke="#f59e0b"
              strokeWidth="1.4"
              strokeDasharray="6 4"
            />
            <text x={svgW - padR - 4} y={toY(threshold) - 5} textAnchor="end" fill="#fcd34d" fontSize="10">
              Threshold {threshold}
              {activeSeries.unit}
            </text>

            {conePoly && <polygon points={conePoly} fill="rgba(167, 139, 250, 0.18)" />}
            <path d={obsPath} fill="none" stroke="#38bdf8" strokeWidth="2.1" />
            {forecastPath && (
              <path d={forecastPath} fill="none" stroke={accent} strokeWidth="2.1" strokeDasharray="5 4" />
            )}

            {anomalies.map((a, idx) => (
              <circle
                key={`${a.timeMs}-${idx}`}
                cx={toX(a.timeMs)}
                cy={toY(a.value)}
                r="4.5"
                fill="#ef4444"
                stroke="#ffffff"
                strokeWidth="1.2"
              />
            ))}

            <text x={padL} y={padT + 10} fill="#94a3b8" fontSize="10">
              Max {maxV.toFixed(1)}
              {activeSeries.unit}
            </text>
            <text x={padL} y={svgH - 8} fill="#94a3b8" fontSize="10">
              Min {minV.toFixed(1)}
              {activeSeries.unit}
            </text>
          </svg>
        </div>
      )}

      {/* Causal Lead-Lag Matrix */}
      {showCausalMatrix && (
        <div
          data-testid="causal-matrix-section"
          style={{
            background: cardBg,
            border: `1px solid ${border}`,
            borderRadius: 10,
            padding: 12,
          }}
        >
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>
            Cross-Metric Granger Lead-Lag Causal Matrix ({seriesList.length} series analyzed)
          </div>
          {causalLinks.length > 0 ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
              {causalLinks.slice(0, 6).map((link, idx) => (
                <div
                  key={idx}
                  style={{
                    background: 'rgba(15, 23, 42, 0.55)',
                    border: `1px solid ${border}`,
                    borderRadius: 8,
                    padding: '8px 10px',
                    fontSize: 12,
                  }}
                >
                  <div>
                    <strong>{link.source}</strong> → <strong>{link.target}</strong>
                  </div>
                  <div style={{ fontSize: 11, opacity: 0.8, marginTop: 3 }}>
                    Lag: {link.lag} step(s) · r={link.correlation} · ΔR²={link.deltaR2} · F={link.fStat} (
                    {link.confidence})
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 12, opacity: 0.82 }}>
              Single-series / independent signal mode ({activeSeries.name}):{' '}
              {shifts.length > 0
                ? `Detected ${shifts.length} CUSUM regime shift(s), largest ${shifts[0].direction} (${shifts[0].deltaPct}%).`
                : `Latest ${activeSeries.latest.toFixed(2)}${activeSeries.unit}, avg ${activeSeries.avg.toFixed(2)}${activeSeries.unit}, no strong lagged cross-series propagation found.`}
            </div>
          )}
        </div>
      )}

      <footer
        style={{
          marginTop: 'auto',
          paddingTop: 8,
          borderTop: `1px solid ${border}`,
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          fontSize: 11,
          opacity: 0.8,
        }}
      >
        <span>OpsPulse AI Causal & Forecast Studio · In-Browser Machine Intelligence</span>
        <span data-testid="developer-attribution">{DEVELOPER_ATTRIBUTION}</span>
      </footer>
    </div>
  );
};
