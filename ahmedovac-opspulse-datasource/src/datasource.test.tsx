import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  CoreApp,
  DataQueryRequest,
  DataSourceInstanceSettings,
  DataSourceSettings,
  dateTime,
  LoadingState,
  PluginType,
} from '@grafana/data';
import { DataSource } from './datasource';
import { DEVELOPER_ATTRIBUTION } from './constants';
import { ConfigEditor } from './components/ConfigEditor';
import { QueryEditor } from './components/QueryEditor';
import { OpsPulseDataSourceOptions, OpsPulseQuery, OpsPulseSecureJsonData } from './types';

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  getTemplateSrv: () => ({
    replace: (val: string) => val.replace('$service', 'api-gateway').replace('$metric', 'cpu_usage'),
  }),
}));

function makeInstanceSettings(): DataSourceInstanceSettings<OpsPulseDataSourceOptions> {
  return {
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    id: 1,
    uid: 'opspulse-ds',
    name: 'OpsPulse',
    type: 'ahmedovac-opspulse-datasource',
    access: 'proxy',
    meta: {
      id: 'ahmedovac-opspulse-datasource',
      name: 'Opspulse',
      type: PluginType.datasource,
      info: {
        author: { name: 'Atahan Timuray & Ahmet Akif Öcal' },
        description: '',
        links: [],
        logos: { small: '', large: '' },
        screenshots: [],
        updated: '',
        version: '1.0.0',
      },
      module: '',
      baseUrl: '',
    },
    readOnly: false,
    jsonData: {
      baseUrl: 'http://mock-api:4000',
      wsUrl: 'ws://localhost:4000/ws/telemetry',
      aiGatewayUrl: 'http://ai-gateway:4001',
    },
  };
}

describe('OpsPulse DataSource frontend', () => {
  test('provides default query and interpolates template variables', () => {
    const ds = new DataSource(makeInstanceSettings());
    const defaults = ds.getDefaultQuery(CoreApp.PanelEditor);
    expect(defaults.queryMode).toBe('timeseries');
    expect(defaults.format).toBe('json');
    expect(defaults.aggregation).toBe('none');

    const interpolated = ds.applyTemplateVariables(
      {
        refId: 'A',
        queryMode: 'timeseries',
        service: '$service',
        metric: '$metric',
      },
      {}
    );
    expect(interpolated.service).toBe('api-gateway');
    expect(interpolated.metric).toBe('cpu_usage');
  });

  test('filterQuery skips hidden or empty custom queries', () => {
    const ds = new DataSource(makeInstanceSettings());
    expect(ds.filterQuery({ refId: 'A', queryMode: 'timeseries' })).toBe(true);
    expect(ds.filterQuery({ refId: 'A', queryMode: 'live_stream' })).toBe(true);
    expect(ds.filterQuery({ refId: 'A', queryMode: 'timeseries', hide: true })).toBe(false);
    expect(ds.filterQuery({ refId: 'A', queryMode: 'custom', customPath: '' })).toBe(false);
    expect(ds.filterQuery({ refId: 'A', queryMode: 'custom', customPath: '/api/v1/timeseries.csv' })).toBe(true);
  });

  test('streams live WebSocket telemetry frames with rolling buffer and clean teardown', () => {
    const originalWs = globalThis.WebSocket;
    const mockSockets: Array<{
      url: string;
      readyState: number;
      onmessage: ((ev: MessageEvent) => void) | null;
      onerror: (() => void) | null;
      onclose: (() => void) | null;
      close: jest.Mock;
    }> = [];

    class FakeWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      url: string;
      readyState = 1;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      close = jest.fn();

      constructor(url: string) {
        this.url = url;
        mockSockets.push(this);
      }
    }

    (globalThis as unknown as { WebSocket: typeof WebSocket }).WebSocket = FakeWebSocket as unknown as typeof WebSocket;

    try {
      const ds = new DataSource(makeInstanceSettings());
      const req: DataQueryRequest<OpsPulseQuery> = {
        requestId: 'req-1',
        interval: '1s',
        intervalMs: 1000,
        range: {
          from: dateTime('2026-11-10T10:00:00Z'),
          to: dateTime('2026-11-10T10:10:00Z'),
          raw: { from: 'now-10m', to: 'now' },
        },
        scopedVars: {},
        targets: [
          {
            refId: 'WS1',
            queryMode: 'live_stream',
            service: 'all',
            metric: 'cpu_usage',
            streamIntervalMs: 500,
            streamBufferSize: 10,
          },
        ],
        timezone: 'utc',
        app: CoreApp.PanelViewer,
        startTime: Date.now(),
      };

      const emissions: Array<{ state?: LoadingState; framesCount: number }> = [];
      const sub = ds.query(req).subscribe((res) => {
        emissions.push({ state: res.state, framesCount: res.data.length });
      });

      expect(mockSockets.length).toBe(1);
      expect(mockSockets[0].url).toContain('ws://localhost:4000/ws/telemetry');
      expect(mockSockets[0].url).toContain('metric=cpu_usage');

      mockSockets[0].onmessage?.({
        data: JSON.stringify({
          type: 'telemetry_tick',
          timestampMs: Date.parse('2026-11-10T10:05:00Z'),
          cluster: { cpu_usage: 63.4 },
        }),
      } as MessageEvent);

      expect(emissions.length).toBe(1);
      expect(emissions[0].state).toBe(LoadingState.Streaming);
      expect(emissions[0].framesCount).toBe(1);

      sub.unsubscribe();
      expect(mockSockets[0].close).toHaveBeenCalled();
    } finally {
      (globalThis as unknown as { WebSocket: typeof WebSocket }).WebSocket = originalWs;
    }
  });

  test('ConfigEditor renders baseUrl, wsUrl, API key, AI gateway, and group attribution', () => {
    const onOptionsChange = jest.fn();
    const settings = {
      ...makeInstanceSettings(),
      orgId: 1,
      typeLogoUrl: '',
      typeName: 'Opspulse',
      user: '',
      basicAuthUser: '',
      url: '',
      database: '',
      basicAuth: false,
      isDefault: false,
      secureJsonFields: { apiKey: false },
      secureJsonData: {},
    } as unknown as DataSourceSettings<OpsPulseDataSourceOptions, OpsPulseSecureJsonData>;
    render(
      <ConfigEditor
        options={settings}
        onOptionsChange={onOptionsChange}
      />
    );

    const baseUrlInput = screen.getByPlaceholderText('http://mock-api:4000') as HTMLInputElement;
    expect(baseUrlInput.value).toBe('http://mock-api:4000');

    const wsUrlInput = screen.getByPlaceholderText('ws://localhost:4000/ws/telemetry') as HTMLInputElement;
    expect(wsUrlInput.value).toBe('ws://localhost:4000/ws/telemetry');

    expect(screen.getByTestId('datasource-developer-attribution')).toHaveTextContent(DEVELOPER_ATTRIBUTION);

    fireEvent.change(baseUrlInput, { target: { value: 'http://localhost:4000' } });
    expect(onOptionsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        jsonData: expect.objectContaining({ baseUrl: 'http://localhost:4000' }),
      })
    );
  });

  test('QueryEditor updates query mode, format, aggregation, and renders attribution', () => {
    const ds = new DataSource(makeInstanceSettings());
    const onChange = jest.fn();
    const onRunQuery = jest.fn();
    const query: OpsPulseQuery = { refId: 'A', queryMode: 'timeseries', metric: 'all', service: 'all', format: 'json' };

    render(
      <QueryEditor
        datasource={ds}
        query={query}
        onChange={onChange}
        onRunQuery={onRunQuery}
      />
    );

    const csvRadio = screen.getByLabelText('CSV');
    fireEvent.click(csvRadio);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv' }));
    expect(onRunQuery).toHaveBeenCalled();
    expect(screen.getByText(DEVELOPER_ATTRIBUTION)).toBeInTheDocument();
  });
});
