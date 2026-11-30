import React, { useMemo, useState } from 'react';
import { PanelProps } from '@grafana/data';
import { useTheme2 } from '@grafana/ui';
import { DEVELOPER_ATTRIBUTION } from '../constants';
import { useOpsPulseWebSocket } from '../hooks/useOpsPulseWebSocket';
import { LivePanelOptions } from '../types';
import { TopologyGraph } from './TopologyGraph';

interface Props extends PanelProps<LivePanelOptions> {}

export const LivePanel: React.FC<Props> = ({ options, width, height }) => {
  const theme = useTheme2();
  const accent = options.accentColor || '#22d3ee';
  const wsUrl = (options.wsUrl || 'ws://localhost:4000/ws/telemetry').trim();
  const serviceFilter = options.serviceFilter || 'all';
  const intervalMs = options.streamIntervalMs ?? 1000;
  const autoConnect = options.autoConnect ?? true;
  const showTopology = options.showTopology ?? true;
  const showLiveFeed = options.showLiveFeed ?? true;
  const maxFeedItems = options.maxFeedItems ?? 15;

  const [selectedService, setSelectedService] = useState<string>('inference-worker');
  const [spikeTarget, setSpikeTarget] = useState<string>('inference-worker');

  const ws = useOpsPulseWebSocket({
    wsUrl,
    serviceFilter,
    intervalMs,
    autoConnect,
    maxFeedItems,
  });

  const inspectedNode = useMemo(
    () => ws.services.find((s) => s.service === selectedService) ?? ws.services[0] ?? null,
    [ws.services, selectedService]
  );

  const bg = theme.isDark ? '#0b1018' : theme.colors.background.canvas;
  const cardBg = theme.isDark ? '#121925' : theme.colors.background.primary;
  const border = theme.isDark ? 'rgba(148, 163, 184, 0.18)' : theme.colors.border.weak;

  const badgeColor =
    ws.status === 'connected'
      ? '#22c55e'
      : ws.status === 'paused'
        ? '#94a3b8'
        : ws.status === 'error'
          ? '#ef4444'
          : '#f59e0b';

  const sparkPath = useMemo(() => {
    if (ws.cpuHistory.length < 2) {
      return '';
    }
    const minV = Math.min(...ws.cpuHistory, 20);
    const maxV = Math.max(...ws.cpuHistory, 80);
    const span = Math.max(1, maxV - minV);
    return ws.cpuHistory
      .map((val, idx) => {
        const x = (idx / Math.max(1, ws.cpuHistory.length - 1)) * 180;
        const y = 34 - ((val - minV) / span) * 28;
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [ws.cpuHistory]);

  return (
    <div
      data-testid="opspulse-live-panel-root"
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
      {/* Header & Controls */}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 14 }}>OpsPulse Live WebSocket Telemetry & Topology</strong>
          <span
            data-testid="ws-status-badge"
            style={{
              padding: '2px 10px',
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 700,
              border: `1px solid ${badgeColor}`,
              color: badgeColor,
              textTransform: 'uppercase',
            }}
          >
            {ws.status === 'connected' ? 'LIVE · WS' : ws.status.toUpperCase()} · Ticks: {ws.tickCount}
          </span>
          {ws.lastTimestamp && (
            <span style={{ fontSize: 11, opacity: 0.72 }}>
              Last: {new Date(ws.lastTimestamp).toLocaleTimeString()}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            aria-label="Chaos spike target service"
            value={spikeTarget}
            onChange={(e) => setSpikeTarget(e.target.value)}
            style={{
              background: '#0f172a',
              color: '#e2e8f0',
              border: `1px solid ${border}`,
              borderRadius: 6,
              padding: '5px 8px',
              fontSize: 12,
            }}
          >
            <option value="inference-worker">inference-worker</option>
            <option value="api-gateway">api-gateway</option>
            <option value="telemetry-ingestor">telemetry-ingestor</option>
            <option value="auth-service">auth-service</option>
            <option value="billing-core">billing-core</option>
          </select>

          <button
            type="button"
            data-testid="inject-spike-button"
            onClick={() => ws.injectSpike(spikeTarget, 'all')}
            disabled={ws.status !== 'connected'}
            style={{
              background: 'rgba(239, 68, 68, 0.2)',
              color: '#fca5a5',
              border: '1px solid rgba(239, 68, 68, 0.5)',
              borderRadius: 6,
              padding: '5px 10px',
              fontSize: 12,
              fontWeight: 600,
              cursor: ws.status === 'connected' ? 'pointer' : 'not-allowed',
            }}
          >
            Inject Live Chaos Spike
          </button>

          <button
            type="button"
            data-testid="toggle-pause-button"
            onClick={ws.togglePause}
            style={{
              background: accent,
              color: '#06101b',
              border: 'none',
              borderRadius: 6,
              padding: '5px 11px',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {ws.paused ? 'Resume Stream' : 'Pause'}
          </button>

          <button
            type="button"
            onClick={ws.reconnect}
            style={{
              background: 'rgba(148, 163, 184, 0.14)',
              color: '#e2e8f0',
              border: `1px solid ${border}`,
              borderRadius: 6,
              padding: '5px 10px',
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            Reconnect
          </button>
        </div>
      </div>

      {ws.errorMsg && (
        <div
          role="alert"
          data-testid="ws-error-banner"
          style={{
            background: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(239, 68, 68, 0.45)',
            borderRadius: 8,
            padding: '8px 12px',
            fontSize: 12,
            color: '#fecaca',
          }}
        >
          {ws.errorMsg}
        </div>
      )}

      {/* Live Cluster KPI Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 10,
        }}
      >
        <div style={{ background: cardBg, border: `1px solid ${border}`, borderRadius: 8, padding: '10px 12px' }}>
          <div style={{ fontSize: 11, opacity: 0.72 }}>Cluster CPU (Live)</div>
          <div data-testid="live-cpu-value" style={{ fontSize: 20, fontWeight: 700 }}>
            {ws.cluster ? `${ws.cluster.cpu_usage.toFixed(1)}%` : '—'}
          </div>
          {sparkPath && (
            <svg viewBox="0 0 180 38" style={{ width: '100%', height: 28, marginTop: 4 }}>
              <path d={sparkPath} fill="none" stroke={accent} strokeWidth="2" />
            </svg>
          )}
        </div>
        <div style={{ background: cardBg, border: `1px solid ${border}`, borderRadius: 8, padding: '10px 12px' }}>
          <div style={{ fontSize: 11, opacity: 0.72 }}>Cluster Memory</div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>
            {ws.cluster ? `${ws.cluster.memory_usage.toFixed(1)}%` : '—'}
          </div>
        </div>
        <div style={{ background: cardBg, border: `1px solid ${border}`, borderRadius: 8, padding: '10px 12px' }}>
          <div style={{ fontSize: 11, opacity: 0.72 }}>API Latency (p95)</div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>
            {ws.cluster ? `${ws.cluster.api_latency.toFixed(1)} ms` : '—'}
          </div>
        </div>
        <div style={{ background: cardBg, border: `1px solid ${border}`, borderRadius: 8, padding: '10px 12px' }}>
          <div style={{ fontSize: 11, opacity: 0.72 }}>Error Rate & RPS</div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>
            {ws.cluster ? `${ws.cluster.error_rate.toFixed(2)}%` : '—'}
          </div>
          <div style={{ fontSize: 11, opacity: 0.72 }}>
            {ws.cluster ? `${Math.round(ws.cluster.request_throughput)} req/s` : ''}
          </div>
        </div>
      </div>

      {/* Topology + Inspected Node + Live Feed */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 12 }}>
        {showTopology && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <TopologyGraph
              services={ws.services}
              edges={ws.edges}
              selectedService={selectedService}
              onSelectService={setSelectedService}
              accentColor={accent}
            />
            {inspectedNode && (
              <div
                data-testid="inspected-node-card"
                style={{
                  background: cardBg,
                  border: `1px solid ${border}`,
                  borderRadius: 8,
                  padding: '10px 12px',
                  fontSize: 12,
                  display: 'flex',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div>
                  <strong>{inspectedNode.service}</strong> ({inspectedNode.region}) · Status:{' '}
                  <strong>{inspectedNode.status.toUpperCase()}</strong>
                </div>
                <div style={{ opacity: 0.85 }}>
                  CPU {inspectedNode.cpu_usage}% · Mem {inspectedNode.memory_usage}% · p95{' '}
                  {inspectedNode.api_latency}ms · Err {inspectedNode.error_rate}%
                </div>
              </div>
            )}
          </div>
        )}

        {showLiveFeed && (
          <div
            data-testid="live-event-feed"
            style={{
              background: cardBg,
              border: `1px solid ${border}`,
              borderRadius: 10,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#cbd5e1' }}>
              Live Stream Event & Alert Feed
            </div>
            {ws.feed.length === 0 ? (
              <div style={{ fontSize: 12, opacity: 0.7 }}>Waiting for live WebSocket events…</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 240, overflowY: 'auto' }}>
                {ws.feed.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      fontSize: 11.5,
                      padding: '6px 8px',
                      borderRadius: 6,
                      background:
                        item.severity === 'critical'
                          ? 'rgba(239, 68, 68, 0.14)'
                          : item.severity === 'warning'
                            ? 'rgba(245, 158, 11, 0.14)'
                            : 'rgba(148, 163, 184, 0.08)',
                    }}
                  >
                    <span style={{ opacity: 0.65, marginRight: 6 }}>
                      {new Date(item.timestamp).toLocaleTimeString()}
                    </span>
                    {item.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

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
        <span>OpsPulse Live Topology & WebSocket Stream Panel</span>
        <span data-testid="developer-attribution">{DEVELOPER_ATTRIBUTION}</span>
      </footer>
    </div>
  );
};
