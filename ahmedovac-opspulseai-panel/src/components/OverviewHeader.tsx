import React from 'react';
import { css } from '@emotion/css';
import { OverviewSnapshot } from '../types';
import { statusColors } from './styles';

interface OverviewHeaderProps {
  overview: OverviewSnapshot;
  timeRange: { from: string; to: string };
  styles: ReturnType<typeof import('./styles').getPanelStyles>;
  isLoading: boolean;
}

export const OverviewHeader: React.FC<OverviewHeaderProps> = ({
  overview,
  timeRange,
  styles,
  isLoading,
}) => {
  const palette = statusColors(overview.overallStatus);

  const formattedUpdated = overview.lastUpdated
    ? new Date(overview.lastUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—';

  return (
    <section aria-label="System Health Overview" className={styles.overviewBanner} data-testid="opspulse-overview">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '-0.01em',
            }}
          >
            OpsPulse AI — Infrastructure Intelligence
          </span>
          <span
            className={styles.pill}
            style={{
              background: palette.bg,
              color: palette.text,
              border: `1px solid ${palette.border}`,
            }}
            data-testid="overview-status-badge"
          >
            System {overview.overallStatus.toUpperCase()}
          </span>
          {isLoading && (
            <span
              className={styles.pill}
              style={{
                background: 'rgba(56, 189, 248, 0.15)',
                color: '#7dd3fc',
                border: '1px solid rgba(56, 189, 248, 0.4)',
              }}
            >
              Syncing…
            </span>
          )}
        </div>
        <div style={{ fontSize: 12, opacity: 0.78 }}>
          Last observation: <strong>{formattedUpdated}</strong>
          {timeRange.from && timeRange.to && (
            <>
              {' · '}Window: {new Date(timeRange.from).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} –{' '}
              {new Date(timeRange.to).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </>
          )}
        </div>
      </div>

      <div
        className={css`
          display: flex;
          align-items: center;
          gap: 18px;
          flex-wrap: wrap;
        `}
      >
        <MetricPill
          label="Health Score"
          value={overview.healthScore !== null ? `${overview.healthScore.toFixed(1)}%` : '—'}
          color={palette.text}
        />
        <MetricPill
          label="Services Healthy"
          value={
            overview.totalServices > 0
              ? `${overview.healthyServices} / ${overview.totalServices}`
              : '—'
          }
          color={overview.criticalServices > 0 ? '#fca5a5' : '#86efac'}
        />
        <MetricPill
          label="Active Incidents"
          value={String(overview.activeIncidents)}
          color={overview.activeIncidents > 0 ? '#fca5a5' : '#86efac'}
        />
        <MetricPill
          label="Window Incidents"
          value={String(overview.totalIncidents)}
          color="#cbd5e1"
        />
      </div>
    </section>
  );
};

const MetricPill: React.FC<{ label: string; value: string; color: string }> = ({ label, value, color }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 82 }}>
    <span style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em', opacity: 0.7 }}>
      {label}
    </span>
    <span style={{ fontSize: 18, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color }}>{value}</span>
  </div>
);
