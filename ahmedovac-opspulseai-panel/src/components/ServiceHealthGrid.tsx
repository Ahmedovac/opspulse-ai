import React, { useState } from 'react';
import { ServiceHealthItem } from '../types';
import { statusColors } from './styles';

interface ServiceHealthGridProps {
  services: ServiceHealthItem[];
  styles: ReturnType<typeof import('./styles').getPanelStyles>;
}

export const ServiceHealthGrid: React.FC<ServiceHealthGridProps> = ({ services, styles }) => {
  const [selectedService, setSelectedService] = useState<string | null>(null);

  return (
    <section className={styles.card} aria-label="Service Health Indicators" data-testid="opspulse-services">
      <div className={styles.sectionTitleRow}>
        <h3 className={styles.sectionTitle}>
          <span className={styles.accentDot} /> Service Health Indicators
        </h3>
        <span style={{ fontSize: 12, opacity: 0.7 }}>{services.length} service(s)</span>
      </div>

      {services.length === 0 ? (
        <div className={styles.emptyBox}>
          No service health DataFrame returned. Add a Service Health query target to view per-service telemetry.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {services.map((svc) => {
            const palette = statusColors(svc.status);
            const expanded = selectedService === svc.service;
            return (
              <div
                key={svc.service}
                style={{
                  border: '1px solid rgba(148, 163, 184, 0.14)',
                  borderRadius: 8,
                  padding: '10px 12px',
                  background: 'rgba(255, 255, 255, 0.02)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setSelectedService(expanded ? null : svc.service)}
                  aria-expanded={expanded}
                  style={{
                    width: '100%',
                    background: 'transparent',
                    border: 'none',
                    color: 'inherit',
                    padding: 0,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                    textAlign: 'left',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: 999,
                        background: palette.text,
                        boxShadow: `0 0 6px ${palette.text}`,
                      }}
                    />
                    <strong style={{ fontSize: 13 }}>{svc.service}</strong>
                    <span style={{ fontSize: 11, opacity: 0.65 }}>{svc.region}</span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
                    <span title="CPU Usage">CPU {fmtNum(svc.cpu_usage, '%')}</span>
                    <span title="Memory Usage">Mem {fmtNum(svc.memory_usage, '%')}</span>
                    <span title="p95 Latency">p95 {fmtNum(svc.api_latency_ms, 'ms')}</span>
                    <span title="Error Rate">Err {fmtNum(svc.error_rate_pct, '%', 2)}</span>
                    <span
                      className={styles.pill}
                      style={{
                        background: palette.bg,
                        color: palette.text,
                        border: `1px solid ${palette.border}`,
                      }}
                    >
                      {svc.status}
                    </span>
                  </div>
                </button>

                {expanded && (
                  <div
                    style={{
                      marginTop: 10,
                      paddingTop: 10,
                      borderTop: '1px solid rgba(148, 163, 184, 0.14)',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
                      gap: 8,
                      fontSize: 11,
                    }}
                  >
                    <div>
                      <div style={{ opacity: 0.65 }}>Throughput</div>
                      <strong>{svc.throughput_rps !== null ? `${Math.round(svc.throughput_rps)} req/s` : '—'}</strong>
                    </div>
                    <div>
                      <div style={{ opacity: 0.65 }}>Uptime</div>
                      <strong>{fmtNum(svc.uptime_pct, '%', 2)}</strong>
                    </div>
                    <div>
                      <div style={{ opacity: 0.65 }}>Last Updated</div>
                      <strong>{svc.last_updated ? new Date(svc.last_updated).toLocaleTimeString() : '—'}</strong>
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

function fmtNum(val: number | null, unit: string, decimals = 1): string {
  if (val === null || !Number.isFinite(val)) {
    return '—';
  }
  return `${val.toFixed(decimals)}${unit}`;
}
