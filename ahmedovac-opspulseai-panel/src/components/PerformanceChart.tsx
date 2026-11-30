import React, { useMemo, useState } from 'react';
import { ChartDisplayMode, OpsPulsePanelOptions, TelemetrySeries } from '../types';
import { EnsembleAnomalyPoint, SeriesForecast } from '../utils/clientAiEngine';
import { formatMetricValue } from '../utils/dataframe';

interface PerformanceChartProps {
  series: TelemetrySeries[];
  displayMode: ChartDisplayMode;
  options: OpsPulsePanelOptions;
  anomalies?: EnsembleAnomalyPoint[];
  forecasts?: SeriesForecast[];
  styles: ReturnType<typeof import('./styles').getPanelStyles>;
}

const SERIES_PALETTE = ['#38bdf8', '#a78bfa', '#f59e0b', '#f43f5e', '#34d399', '#60a5fa'];

function triggerBrowserDownload(filename: string, mimeType: string, content: string) {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export const PerformanceChart: React.FC<PerformanceChartProps> = ({
  series,
  displayMode,
  options,
  anomalies = [],
  forecasts = [],
  styles,
}) => {
  const nonEmptySeries = useMemo(() => series.filter((s) => s.points.length > 0), [series]);
  const [hiddenIds, setHiddenIds] = useState<Record<string, boolean>>({});
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const visibleSeries = useMemo(() => {
    const active = nonEmptySeries.filter((s) => !hiddenIds[s.id]);
    return active.length > 0 ? active : nonEmptySeries.slice(0, 1);
  }, [nonEmptySeries, hiddenIds]);

  const singleUnit = useMemo(() => {
    const units = new Set(visibleSeries.map((s) => s.unit || 'value'));
    return units.size === 1 ? Array.from(units)[0] : null;
  }, [visibleSeries]);

  const activeForecast = useMemo(() => {
    if (!options.showForecastOverlay || visibleSeries.length !== 1) {
      return null;
    }
    return forecasts.find((f) => f.seriesId === visibleSeries[0].id) ?? null;
  }, [options.showForecastOverlay, visibleSeries, forecasts]);

  const visibleAnomalies = useMemo(() => {
    if (!options.showAnomalyMarkers) {
      return [];
    }
    const visibleSet = new Set(visibleSeries.map((s) => s.id));
    return anomalies.filter((a) => visibleSet.has(a.seriesId));
  }, [options.showAnomalyMarkers, visibleSeries, anomalies]);

  const timeBounds = useMemo(() => {
    let minT = Infinity;
    let maxT = -Infinity;
    for (const s of visibleSeries) {
      for (const pt of s.points) {
        if (pt.timeMs < minT) {
          minT = pt.timeMs;
        }
        if (pt.timeMs > maxT) {
          maxT = pt.timeMs;
        }
      }
    }
    if (activeForecast) {
      for (const fp of activeForecast.points) {
        if (fp.timeMs > maxT) {
          maxT = fp.timeMs;
        }
      }
    }
    if (!Number.isFinite(minT) || !Number.isFinite(maxT)) {
      return { minT: 0, maxT: 1 };
    }
    return { minT, maxT: maxT > minT ? maxT : minT + 60000 };
  }, [visibleSeries, activeForecast]);

  const valueBounds = useMemo(() => {
    if (!singleUnit) {
      return { minV: 0, maxV: 100 };
    }
    let minV = Infinity;
    let maxV = -Infinity;
    for (const s of visibleSeries) {
      for (const pt of s.points) {
        if (pt.value < minV) {
          minV = pt.value;
        }
        if (pt.value > maxV) {
          maxV = pt.value;
        }
      }
    }
    if (activeForecast) {
      for (const fp of activeForecast.points) {
        if (fp.lower95 < minV) {
          minV = fp.lower95;
        }
        if (fp.upper95 > maxV) {
          maxV = fp.upper95;
        }
      }
    }
    if (!Number.isFinite(minV)) {
      return { minV: 0, maxV: 100 };
    }
    const pad = Math.max((maxV - minV) * 0.12, 1);
    return {
      minV: Math.max(0, Math.floor((minV - pad) * 10) / 10),
      maxV: Math.ceil((maxV + pad) * 10) / 10,
    };
  }, [visibleSeries, singleUnit, activeForecast]);

  const thresholdValue = useMemo(() => {
    if (visibleSeries.length !== 1) {
      return null;
    }
    const key = visibleSeries[0].metricKey;
    if (key === 'cpu_usage') {
      return options.cpuWarningThreshold;
    }
    if (key === 'memory_usage') {
      return options.memoryWarningThreshold;
    }
    if (key === 'error_rate') {
      return options.errorRateThreshold;
    }
    return null;
  }, [visibleSeries, options]);

  if (nonEmptySeries.length === 0) {
    return (
      <section className={styles.card} aria-label="Time-Series Performance Chart">
        <div className={styles.sectionTitleRow}>
          <h3 className={styles.sectionTitle}>
            <span className={styles.accentDot} /> Performance Time Series
          </h3>
        </div>
        <div className={styles.emptyBox}>
          No time-series data points returned for the current query window.
        </div>
      </section>
    );
  }

  const svgWidth = 860;
  const svgHeight = 250;
  const padLeft = 52;
  const padRight = 18;
  const padTop = 16;
  const padBottom = 30;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const toX = (t: number) =>
    padLeft + ((t - timeBounds.minT) / (timeBounds.maxT - timeBounds.minT)) * plotW;

  const toY = (val: number, s: TelemetrySeries) => {
    let minV = valueBounds.minV;
    let maxV = valueBounds.maxV;
    if (!singleUnit && s.min !== null && s.max !== null) {
      minV = s.min * 0.9;
      maxV = s.max * 1.1;
    }
    const span = maxV - minV || 1;
    return padTop + plotH - ((val - minV) / span) * plotH;
  };

  const primarySeries = visibleSeries[0];
  const hoverPoints = primarySeries.points;
  const activeHoverIdx =
    hoverIdx !== null && hoverPoints.length > 0
      ? Math.min(hoverPoints.length - 1, Math.max(0, hoverIdx))
      : null;

  const hoverTimeMs = activeHoverIdx !== null ? hoverPoints[activeHoverIdx].timeMs : null;

  const toggleSeries = (id: string) => {
    setHiddenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isolateSeries = (id: string) => {
    const next: Record<string, boolean> = {};
    for (const s of nonEmptySeries) {
      next[s.id] = s.id !== id;
    }
    setHiddenIds(next);
  };

  const showAll = () => setHiddenIds({});

  const exportCsv = () => {
    const rows = ['timestamp,series,metric,service,value,unit'];
    for (const s of visibleSeries) {
      for (const pt of s.points) {
        rows.push(
          `${new Date(pt.timeMs).toISOString()},"${s.name.replace(/"/g, '""')}",${s.metricKey},${s.service},${pt.value},${s.unit}`
        );
      }
    }
    triggerBrowserDownload('opspulse-telemetry.csv', 'text/csv;charset=utf-8', rows.join('\n'));
  };

  const exportJson = () => {
    const payload = visibleSeries.map((s) => ({
      name: s.name,
      metricKey: s.metricKey,
      service: s.service,
      unit: s.unit,
      points: s.points.map((pt) => ({ timestamp: new Date(pt.timeMs).toISOString(), value: pt.value })),
    }));
    triggerBrowserDownload('opspulse-telemetry.json', 'application/json', JSON.stringify(payload, null, 2));
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const val = valueBounds.minV + (valueBounds.maxV - valueBounds.minV) * (1 - frac);
    const y = padTop + frac * plotH;
    return {
      y,
      label: singleUnit
        ? `${val.toFixed(singleUnit === '%' ? 0 : 1)}${singleUnit}`
        : `${Math.round((1 - frac) * 100)}%`,
    };
  });

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const t = timeBounds.minT + (timeBounds.maxT - timeBounds.minT) * frac;
    return {
      x: padLeft + frac * plotW,
      label: new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  });

  return (
    <section className={styles.card} aria-label="Time-Series Performance Chart" data-testid="opspulse-chart">
      <div className={styles.sectionTitleRow}>
        <h3 className={styles.sectionTitle}>
          <span className={styles.accentDot} />
          Performance Time Series ({displayMode.toUpperCase()})
          {!singleUnit && <span style={{ fontWeight: 400, textTransform: 'none' }}>· Normalized Multi-Scale</span>}
          {visibleAnomalies.length > 0 && (
            <span
              className={styles.pill}
              data-testid="chart-anomaly-count-badge"
              style={{
                background: 'rgba(245, 158, 11, 0.16)',
                color: '#fcd34d',
                border: '1px solid rgba(245, 158, 11, 0.45)',
              }}
            >
              {visibleAnomalies.length} AI Anomalies
            </span>
          )}
        </h3>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <button
            type="button"
            className={`${styles.chipButton} ${Object.values(hiddenIds).every((v) => !v) ? styles.chipButtonActive : ''}`}
            onClick={showAll}
          >
            All ({nonEmptySeries.length})
          </button>
          {nonEmptySeries.map((s, idx) => {
            const color =
              idx === 0 && options.accentColor ? options.accentColor : SERIES_PALETTE[idx % SERIES_PALETTE.length];
            const active = !hiddenIds[s.id];
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={active}
                title="Click to toggle; double-click to isolate metric"
                onClick={() => toggleSeries(s.id)}
                onDoubleClick={() => isolateSeries(s.id)}
                className={`${styles.chipButton} ${active ? styles.chipButtonActive : ''}`}
                style={{ opacity: active ? 1 : 0.45 }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: color,
                    display: 'inline-block',
                  }}
                />
                {s.name}
              </button>
            );
          })}
          <button type="button" className={styles.chipButton} onClick={exportCsv} data-testid="export-csv-button">
            Export CSV
          </button>
          <button type="button" className={styles.chipButton} onClick={exportJson} data-testid="export-json-button">
            Export JSON
          </button>
        </div>
      </div>

      <div style={{ position: 'relative', width: '100%' }}>
        <svg
          role="img"
          aria-label="Interactive performance time-series chart"
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          style={{ width: '100%', height: 'auto', maxHeight: 280, display: 'block' }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * svgWidth;
            const ratio = Math.min(1, Math.max(0, (relX - padLeft) / plotW));
            const idx = Math.round(ratio * Math.max(0, hoverPoints.length - 1));
            setHoverIdx(idx);
          }}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            {visibleSeries.map((s, idx) => {
              const color =
                idx === 0 && options.accentColor ? options.accentColor : SERIES_PALETTE[idx % SERIES_PALETTE.length];
              return (
                <linearGradient key={s.id} id={`area-grad-${idx}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity="0.34" />
                  <stop offset="100%" stopColor={color} stopOpacity="0.02" />
                </linearGradient>
              );
            })}
          </defs>

          {/* Horizontal grid lines */}
          {yTicks.map((tick, idx) => (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={svgWidth - padRight}
                y2={tick.y}
                stroke="rgba(148, 163, 184, 0.14)"
                strokeDasharray="3 3"
              />
              <text
                x={padLeft - 8}
                y={tick.y + 4}
                textAnchor="end"
                fill="rgba(203, 213, 225, 0.72)"
                fontSize="10"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* X-axis labels */}
          {xTicks.map((tick, idx) => (
            <text
              key={idx}
              x={tick.x}
              y={svgHeight - 8}
              textAnchor="middle"
              fill="rgba(203, 213, 225, 0.72)"
              fontSize="10"
            >
              {tick.label}
            </text>
          ))}

          {/* Warning threshold line when viewing a single thresholded metric */}
          {thresholdValue !== null &&
            thresholdValue >= valueBounds.minV &&
            thresholdValue <= valueBounds.maxV && (
              <g>
                <line
                  x1={padLeft}
                  y1={toY(thresholdValue, visibleSeries[0])}
                  x2={svgWidth - padRight}
                  y2={toY(thresholdValue, visibleSeries[0])}
                  stroke="#f59e0b"
                  strokeWidth="1.4"
                  strokeDasharray="6 4"
                />
                <text
                  x={svgWidth - padRight - 4}
                  y={toY(thresholdValue, visibleSeries[0]) - 5}
                  textAnchor="end"
                  fill="#fcd34d"
                  fontSize="10"
                >
                  Warn {thresholdValue}
                  {visibleSeries[0].unit}
                </text>
              </g>
            )}

          {/* Data series */}
          {visibleSeries.map((s, idx) => {
            const origIdx = nonEmptySeries.findIndex((item) => item.id === s.id);
            const color =
              origIdx === 0 && options.accentColor
                ? options.accentColor
                : SERIES_PALETTE[(origIdx >= 0 ? origIdx : idx) % SERIES_PALETTE.length];

            if (displayMode === 'bars') {
              const barWidth = Math.max(
                2,
                Math.min(12, plotW / Math.max(s.points.length * visibleSeries.length, 10))
              );
              return (
                <g key={s.id}>
                  {s.points.map((pt, pIdx) => {
                    const x = toX(pt.timeMs) - barWidth / 2 + idx * (barWidth * 0.4);
                    const y = toY(pt.value, s);
                    const h = Math.max(1, padTop + plotH - y);
                    return (
                      <rect
                        key={pIdx}
                        x={x}
                        y={y}
                        width={barWidth}
                        height={h}
                        fill={color}
                        fillOpacity="0.72"
                        rx="1.5"
                      />
                    );
                  })}
                </g>
              );
            }

            const linePath = s.points
              .map(
                (pt, pIdx) =>
                  `${pIdx === 0 ? 'M' : 'L'}${toX(pt.timeMs).toFixed(1)},${toY(pt.value, s).toFixed(1)}`
              )
              .join(' ');

            const areaPath =
              displayMode === 'area' && s.points.length > 1
                ? `${linePath} L${toX(s.points[s.points.length - 1].timeMs).toFixed(1)},${(padTop + plotH).toFixed(1)} L${toX(s.points[0].timeMs).toFixed(1)},${(padTop + plotH).toFixed(1)} Z`
                : '';

            return (
              <g key={s.id}>
                {areaPath && <path d={areaPath} fill={`url(#area-grad-${idx})`} />}
                <path d={linePath} fill="none" stroke={color} strokeWidth="2.1" strokeLinejoin="round" />
              </g>
            );
          })}

          {/* Holt Linear Forecast cone when isolated to a single series */}
          {activeForecast && activeForecast.points.length > 0 && visibleSeries[0].points.length > 0 && (
            <g data-testid="chart-forecast-cone">
              {(() => {
                const s = visibleSeries[0];
                const lastObs = s.points[s.points.length - 1];
                const upperPts = [
                  `${toX(lastObs.timeMs).toFixed(1)},${toY(lastObs.value, s).toFixed(1)}`,
                  ...activeForecast.points.map(
                    (fp) => `${toX(fp.timeMs).toFixed(1)},${toY(fp.upper95, s).toFixed(1)}`
                  ),
                ];
                const lowerPts = [
                  ...activeForecast.points
                    .slice()
                    .reverse()
                    .map((fp) => `${toX(fp.timeMs).toFixed(1)},${toY(fp.lower95, s).toFixed(1)}`),
                ];
                const conePoly = [...upperPts, ...lowerPts].join(' ');
                const forecastPath = [
                  `M${toX(lastObs.timeMs).toFixed(1)},${toY(lastObs.value, s).toFixed(1)}`,
                  ...activeForecast.points.map(
                    (fp) => `L${toX(fp.timeMs).toFixed(1)},${toY(fp.point, s).toFixed(1)}`
                  ),
                ].join(' ');

                return (
                  <>
                    <polygon points={conePoly} fill="rgba(167, 139, 250, 0.16)" />
                    <path
                      d={forecastPath}
                      fill="none"
                      stroke="#a78bfa"
                      strokeWidth="2"
                      strokeDasharray="5 4"
                    />
                  </>
                );
              })()}
            </g>
          )}

          {/* Client-Side AI Anomaly Markers */}
          {visibleAnomalies.map((anom, idx) => {
            const targetSeries = visibleSeries.find((s) => s.id === anom.seriesId);
            if (!targetSeries) {
              return null;
            }
            const cx = toX(anom.timeMs);
            const cy = toY(anom.value, targetSeries);
            const ringColor = anom.severity === 'critical' ? '#ef4444' : '#f59e0b';
            return (
              <g key={`${anom.seriesId}-${anom.timeMs}-${idx}`} data-testid="chart-anomaly-marker">
                <circle cx={cx} cy={cy} r="6.5" fill="none" stroke={ringColor} strokeWidth="1.6" strokeOpacity="0.85" />
                <circle cx={cx} cy={cy} r="3" fill={ringColor} />
              </g>
            );
          })}

          {/* Hover crosshair */}
          {hoverTimeMs !== null && (
            <g>
              <line
                x1={toX(hoverTimeMs)}
                y1={padTop}
                x2={toX(hoverTimeMs)}
                y2={padTop + plotH}
                stroke="rgba(226, 232, 240, 0.5)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              {visibleSeries.map((s, idx) => {
                const nearest = findNearestPoint(s.points, hoverTimeMs);
                if (!nearest) {
                  return null;
                }
                const origIdx = nonEmptySeries.findIndex((item) => item.id === s.id);
                const color =
                  origIdx === 0 && options.accentColor
                    ? options.accentColor
                    : SERIES_PALETTE[(origIdx >= 0 ? origIdx : idx) % SERIES_PALETTE.length];
                return (
                  <circle
                    key={s.id}
                    cx={toX(nearest.timeMs)}
                    cy={toY(nearest.value, s)}
                    r="4"
                    fill={color}
                    stroke="#0b1018"
                    strokeWidth="1.5"
                  />
                );
              })}
            </g>
          )}
        </svg>

        {/* Interactive tooltip */}
        {hoverTimeMs !== null && (
          <div
            role="status"
            data-testid="chart-hover-tooltip"
            style={{
              position: 'absolute',
              top: 8,
              right: 14,
              background: 'rgba(11, 16, 24, 0.94)',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              borderRadius: 8,
              padding: '8px 12px',
              fontSize: 11,
              pointerEvents: 'none',
              boxShadow: '0 8px 20px rgba(0,0,0,0.45)',
              minWidth: 185,
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: 4, color: '#e2e8f0' }}>
              {new Date(hoverTimeMs).toLocaleString([], {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </div>
            {visibleSeries.map((s, idx) => {
              const nearest = findNearestPoint(s.points, hoverTimeMs);
              const origIdx = nonEmptySeries.findIndex((item) => item.id === s.id);
              const color =
                origIdx === 0 && options.accentColor
                  ? options.accentColor
                  : SERIES_PALETTE[(origIdx >= 0 ? origIdx : idx) % SERIES_PALETTE.length];
              return (
                <div
                  key={s.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 12,
                    lineHeight: 1.5,
                  }}
                >
                  <span style={{ color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        background: color,
                        display: 'inline-block',
                      }}
                    />
                    {s.name}
                  </span>
                  <strong style={{ fontVariantNumeric: 'tabular-nums', color: '#f8fafc' }}>
                    {nearest ? formatMetricValue(nearest.value, s.unit) : '—'}
                  </strong>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};

function findNearestPoint(points: Array<{ timeMs: number; value: number }>, targetMs: number) {
  if (points.length === 0) {
    return null;
  }
  let best = points[0];
  let bestDiff = Math.abs(points[0].timeMs - targetMs);
  for (let i = 1; i < points.length; i++) {
    const diff = Math.abs(points[i].timeMs - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = points[i];
    }
  }
  return best;
}
