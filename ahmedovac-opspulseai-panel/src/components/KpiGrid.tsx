import React from 'react';
import { KpiMetricSummary } from '../types';
import { formatMetricValue } from '../utils/dataframe';
import { statusColors } from './styles';

interface KpiGridProps {
  kpis: KpiMetricSummary[];
  accentColor: string;
  styles: ReturnType<typeof import('./styles').getPanelStyles>;
}

export const KpiGrid: React.FC<KpiGridProps> = ({ kpis, accentColor, styles }) => {
  return (
    <section aria-label="Key Performance Indicators" data-testid="opspulse-kpi-grid">
      <div className={styles.kpiGrid}>
        {kpis.map((kpi) => {
          const palette = statusColors(kpi.status);
          const sparkPath = buildSparklinePath(kpi.sparkline, 120, 28);
          const deltaLabel =
            kpi.deltaPct !== null
              ? `${kpi.deltaPct >= 0 ? '+' : ''}${kpi.deltaPct.toFixed(1)}% vs avg`
              : 'No window baseline';

          return (
            <article
              key={kpi.key}
              className={styles.kpiCard}
              data-testid={`kpi-card-${kpi.key}`}
              title={`${kpi.label}: latest=${formatMetricValue(kpi.value, kpi.unit)}, min=${formatMetricValue(kpi.min, kpi.unit)}, avg=${formatMetricValue(kpi.avg, kpi.unit)}, max=${formatMetricValue(kpi.max, kpi.unit)}`}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span className={styles.kpiLabel}>{kpi.label}</span>
                <span
                  className={styles.pill}
                  style={{
                    background: palette.bg,
                    color: palette.text,
                    border: `1px solid ${palette.border}`,
                  }}
                >
                  {kpi.status}
                </span>
              </div>

              <div className={styles.kpiValue} data-testid={`kpi-value-${kpi.key}`}>
                {formatMetricValue(kpi.value, kpi.unit)}
              </div>

              {kpi.threshold !== null && kpi.value !== null && (
                <div
                  aria-label={`${kpi.label} threshold utilization`}
                  style={{
                    height: 5,
                    borderRadius: 999,
                    background: 'rgba(148, 163, 184, 0.18)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(4, (kpi.value / Math.max(kpi.threshold * 1.25, 1)) * 100))}%`,
                      height: '100%',
                      background:
                        kpi.status === 'critical'
                          ? '#ef4444'
                          : kpi.status === 'warning'
                            ? '#f59e0b'
                            : accentColor || '#38bdf8',
                      borderRadius: 999,
                    }}
                  />
                </div>
              )}

              {sparkPath ? (
                <svg
                  width="100%"
                  height="28"
                  viewBox="0 0 120 28"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <path
                    d={sparkPath}
                    fill="none"
                    stroke={
                      kpi.status === 'critical'
                        ? '#ef4444'
                        : kpi.status === 'warning'
                          ? '#f59e0b'
                          : accentColor || '#38bdf8'
                    }
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <div style={{ height: 28, fontSize: 11, opacity: 0.55, display: 'flex', alignItems: 'center' }}>
                  No time-series points
                </div>
              )}

              <div className={styles.kpiMeta}>
                <span>{deltaLabel}</span>
                <span>
                  {kpi.threshold !== null
                    ? `Warn ≥ ${kpi.threshold}${kpi.unit}`
                    : kpi.max !== null
                      ? `Peak ${formatMetricValue(kpi.max, kpi.unit)}`
                      : '—'}
                </span>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};

function buildSparklinePath(values: number[], width: number, height: number): string {
  if (values.length < 2) {
    return '';
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pad = 2;
  return values
    .map((v, idx) => {
      const x = (idx / (values.length - 1)) * width;
      const y = height - pad - ((v - min) / span) * (height - pad * 2);
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}
