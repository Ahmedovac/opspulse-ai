import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { dateTime, LoadingState, PanelData, PanelProps } from '@grafana/data';
import { DEVELOPER_ATTRIBUTION } from '../constants';
import { LivePanelOptions } from '../types';
import { LivePanel } from './LivePanel';

function makeOptions(overrides: Partial<LivePanelOptions> = {}): LivePanelOptions {
  return {
    wsUrl: 'ws://localhost:4000/ws/telemetry',
    serviceFilter: 'all',
    streamIntervalMs: 1000,
    autoConnect: true,
    accentColor: '#22d3ee',
    showTopology: true,
    showLiveFeed: true,
    maxFeedItems: 15,
    ...overrides,
  };
}

function makePanelProps(options = makeOptions()): PanelProps<LivePanelOptions> {
  const data: PanelData = {
    state: LoadingState.Done,
    series: [],
    timeRange: {
      from: dateTime('2026-11-10T10:00:00Z'),
      to: dateTime('2026-11-10T11:00:00Z'),
      raw: { from: 'now-1h', to: 'now' },
    },
  };
  return {
    id: 2,
    data,
    timeRange: data.timeRange,
    timeZone: 'utc',
    options,
    onOptionsChange: jest.fn(),
    fieldConfig: { defaults: {}, overrides: [] },
    onFieldConfigChange: jest.fn(),
    transparent: false,
    width: 1000,
    height: 600,
    replaceVariables: (v) => v,
    eventBus: { subscribe: jest.fn(), publish: jest.fn() } as unknown as PanelProps['eventBus'],
    renderCounter: 0,
    title: 'OpsPulse Live Topology',
    onChangeTimeRange: jest.fn(),
  };
}

describe('OpsPulse Live WebSocket Topology Panel', () => {
  test('connects via WebSocket, renders live ticks, inspects topology nodes, and injects chaos spike', () => {
    const originalWs = globalThis.WebSocket;
    const sockets: FakeSocket[] = [];

    class FakeSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      readyState = 1;
      url: string;
      onopen: (() => void) | null = null;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      send = jest.fn();
      close = jest.fn();

      constructor(url: string) {
        this.url = url;
        sockets.push(this);
      }
    }

    (globalThis as unknown as { WebSocket: typeof WebSocket }).WebSocket = FakeSocket as unknown as typeof WebSocket;

    try {
      render(<LivePanel {...makePanelProps()} />);
      expect(sockets.length).toBe(1);

      act(() => {
        sockets[0].onopen?.();
        sockets[0].onmessage?.({
          data: JSON.stringify({
            type: 'telemetry_tick',
            seq: 1,
            timestamp: '2026-11-10T10:30:00Z',
            timestampMs: Date.parse('2026-11-10T10:30:00Z'),
            cluster: {
              cpu_usage: 58.4,
              memory_usage: 69.1,
              api_latency: 112.5,
              error_rate: 0.65,
              request_throughput: 5400,
            },
            services: [
              {
                service: 'api-gateway',
                region: 'us-east-1',
                status: 'healthy',
                cpu_usage: 45,
                memory_usage: 60,
                api_latency: 70,
                error_rate: 0.4,
                request_throughput: 1450,
              },
              {
                service: 'inference-worker',
                region: 'us-east-1',
                status: 'degraded',
                cpu_usage: 79,
                memory_usage: 81,
                api_latency: 210,
                error_rate: 1.8,
                request_throughput: 420,
              },
            ],
            topologyEdges: [
              {
                source: 'api-gateway',
                target: 'inference-worker',
                rps: 300,
                latencyMs: 210,
                errorRatePct: 1.8,
                status: 'degraded',
              },
            ],
            alert: { severity: 'warning', message: 'Elevated pressure on inference-worker' },
          }),
        } as MessageEvent);
      });

      expect(screen.getByTestId('ws-status-badge')).toHaveTextContent('LIVE · WS · Ticks: 1');
      expect(screen.getByTestId('live-cpu-value')).toHaveTextContent('58.4%');
      expect(screen.getByTestId('developer-attribution')).toHaveTextContent(DEVELOPER_ATTRIBUTION);

      // Click topology node to inspect api-gateway
      fireEvent.click(screen.getByTestId('topology-node-api-gateway'));
      expect(screen.getByTestId('inspected-node-card')).toHaveTextContent('api-gateway');

      // Inject chaos spike over WebSocket
      fireEvent.click(screen.getByTestId('inject-spike-button'));
      expect(sockets[0].send).toHaveBeenCalledWith(expect.stringContaining('"type":"inject_spike"'));

      // Pause stream
      fireEvent.click(screen.getByTestId('toggle-pause-button'));
      expect(screen.getByTestId('ws-status-badge')).toHaveTextContent('PAUSED');
    } finally {
      (globalThis as unknown as { WebSocket: typeof WebSocket }).WebSocket = originalWs;
    }
  });
});
