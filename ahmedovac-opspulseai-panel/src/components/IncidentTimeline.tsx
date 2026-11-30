import React, { useMemo, useState } from 'react';
import { IncidentItem } from '../types';
import { statusColors } from './styles';

interface IncidentTimelineProps {
  incidents: IncidentItem[];
  styles: ReturnType<typeof import('./styles').getPanelStyles>;
}

const SEVERITIES = ['all', 'critical', 'high', 'medium', 'low'] as const;

export const IncidentTimeline: React.FC<IncidentTimelineProps> = ({ incidents, styles }) => {
  const [filter, setFilter] = useState<(typeof SEVERITIES)[number]>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (filter === 'all') {
      return incidents;
    }
    return incidents.filter((inc) => inc.severity.toLowerCase() === filter);
  }, [incidents, filter]);

  return (
    <section className={styles.card} aria-label="Incident Timeline" data-testid="opspulse-incidents">
      <div className={styles.sectionTitleRow}>
        <h3 className={styles.sectionTitle}>
          <span className={styles.accentDot} /> Incident Timeline
        </h3>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {SEVERITIES.map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setFilter(sev)}
              aria-pressed={filter === sev}
              className={`${styles.chipButton} ${filter === sev ? styles.chipButtonActive : ''}`}
              style={{ textTransform: 'capitalize', padding: '3px 8px', fontSize: 11 }}
            >
              {sev}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={styles.emptyBox}>
          {incidents.length === 0
            ? 'No incidents recorded in the selected time range.'
            : `No ${filter} severity incidents in the selected window.`}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 330, overflowY: 'auto' }}>
          {filtered.map((inc) => {
            const sevPalette = statusColors(inc.severity);
            const stPalette = statusColors(inc.status);
            const expanded = expandedId === inc.id;
            return (
              <div
                key={inc.id}
                style={{
                  borderLeft: `3px solid ${sevPalette.text}`,
                  background: 'rgba(255, 255, 255, 0.025)',
                  borderRadius: '0 8px 8px 0',
                  padding: '9px 12px',
                }}
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : inc.id)}
                  aria-expanded={expanded}
                  style={{
                    width: '100%',
                    background: 'transparent',
                    border: 'none',
                    color: 'inherit',
                    padding: 0,
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.7 }}>{inc.id}</span>
                      <span
                        className={styles.pill}
                        style={{
                          background: sevPalette.bg,
                          color: sevPalette.text,
                          border: `1px solid ${sevPalette.border}`,
                        }}
                      >
                        {inc.severity}
                      </span>
                      <span
                        className={styles.pill}
                        style={{
                          background: stPalette.bg,
                          color: stPalette.text,
                          border: `1px solid ${stPalette.border}`,
                        }}
                      >
                        {inc.status}
                      </span>
                      <span style={{ fontSize: 11, opacity: 0.75 }}>{inc.service}</span>
                    </div>
                    <span style={{ fontSize: 11, opacity: 0.7 }}>
                      {inc.timestamp ? new Date(inc.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>{inc.title}</div>
                </button>

                {expanded && (
                  <div style={{ marginTop: 8, fontSize: 12, opacity: 0.85, lineHeight: 1.45 }}>
                    <p style={{ margin: '0 0 6px 0' }}>{inc.summary || 'No extended incident notes available.'}</p>
                    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 11, opacity: 0.8 }}>
                      {inc.affected_metric && <span>Metric: {inc.affected_metric}</span>}
                      {inc.peak_value !== null && <span>Peak: {inc.peak_value}</span>}
                      {inc.duration_minutes !== null && <span>Duration: {inc.duration_minutes}m</span>}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
