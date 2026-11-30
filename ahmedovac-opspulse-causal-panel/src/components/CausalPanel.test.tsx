import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { dateTime, FieldType, LoadingState, PanelData, PanelProps, toDataFrame } from '@grafana/data';
import { DEVELOPER_ATTRIBUTION } from '../constants';
import { CausalPanelOptions } from '../types';
import { CausalPanel } from './CausalPanel';

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  PanelDataErrorView: ({ data }: { data: PanelData }) => (
    <div data-testid="mock-panel-error-view">
      {data.series.length === 0 ? 'No data' : 'Error'}
    </div>
  ),
}));

function makeOptions(overrides: Partial<CausalPanelOptions> = {}): CausalPanelOptions {
  return {
    accentColor: '#a78bfa',
    anomalySensitivity: 2.5,
    forecastHorizon: 6,
    warningThreshold: 75,
    showCausalMatrix: true,
    showForecastStudio: true,
    showWhatIfSimulator: true,
    ...overrides,
  };
}

function makePanelProps(data: PanelData, options = makeOptions()): PanelProps<CausalPanelOptions> {
  return {
    id: 3,
    data,
    timeRange: data.timeRange,
    timeZone: 'utc',
    options,
    onOptionsChange: jest.fn(),
    fieldConfig: { defaults: {}, overrides: [] },
    onFieldConfigChange: jest.fn(),
    transparent: false,
    width: 1000,
    height: 700,
    replaceVariables: (v) => v,
    eventBus: { subscribe: jest.fn(), publish: jest.fn() } as unknown as PanelProps['eventBus'],
    renderCounter: 0,
    title: 'OpsPulse AI Causal & Forecast Studio',
    onChangeTimeRange: jest.fn(),
  };
}

describe('OpsPulse AI Causal & Forecast Studio Panel', () => {
  test('renders multi-series Granger causal matrix, Holt forecast, What-If simulator, and attribution', () => {
    const baseMs = Date.parse('2026-11-10T10:00:00Z');
    const n = 24;
    const times = Array.from({ length: n }, (_, i) => baseMs + i * 60000);
    const cpuVals = Array.from({ length: n }, (_, i) => 55 + Math.sin(i / 2) * 10 + (i === 14 ? 26 : 0));
    const latVals = Array.from({ length: n }, (_, i) => 35 + 0.9 * (i > 0 ? cpuVals[i - 1] : cpuVals[0]));

    const data: PanelData = {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          refId: 'A',
          fields: [
            { name: 'time', type: FieldType.time, values: times },
            { name: 'cpu_usage', type: FieldType.number, values: cpuVals, config: { unit: 'percent' } },
          ],
        }),
        toDataFrame({
          refId: 'B',
          fields: [
            { name: 'time', type: FieldType.time, values: times },
            { name: 'api_latency', type: FieldType.number, values: latVals, config: { unit: 'ms' } },
          ],
        }),
      ],
      timeRange: { from: dateTime(times[0]), to: dateTime(times[n - 1]), raw: { from: 'now-30m', to: 'now' } },
    };

    render(<CausalPanel {...makePanelProps(data)} />);

    expect(screen.getByTestId('opspulse-causal-panel-root')).toBeInTheDocument();
    expect(screen.getByTestId('forecast-studio-chart')).toBeInTheDocument();
    expect(screen.getByTestId('causal-matrix-section')).toHaveTextContent('cpu_usage');
    expect(screen.getByTestId('developer-attribution')).toHaveTextContent(DEVELOPER_ATTRIBUTION);

    // Interactive What-If load slider escalates projected SLA breach
    const slider = screen.getByTestId('what-if-load-slider') as HTMLInputElement;
    fireEvent.change(slider, { target: { value: '1.8' } });
    expect(screen.getByTestId('what-if-simulator')).toHaveTextContent('1.80x');
    expect(screen.getByTestId('breach-eta-badge')).toHaveTextContent('SLA Breached NOW');
  });

  test('works cleanly with single-series TestData DB random-walk DataFrames', () => {
    const baseMs = Date.parse('2026-11-10T10:00:00Z');
    const times = Array.from({ length: 16 }, (_, i) => baseMs + i * 60000);
    const vals = [20, 22, 21, 23, 22, 24, 23, 25, 42, 44, 43, 45, 46, 44, 47, 48];

    const data: PanelData = {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          refId: 'A',
          name: 'A-series',
          fields: [
            { name: 'Time', type: FieldType.time, values: times },
            { name: 'Value', type: FieldType.number, values: vals },
          ],
        }),
      ],
      timeRange: { from: dateTime(times[0]), to: dateTime(times[15]), raw: { from: 'now-15m', to: 'now' } },
    };

    render(<CausalPanel {...makePanelProps(data)} />);
    expect(screen.getByTestId('causal-matrix-section')).toHaveTextContent('Single-series / independent signal mode');
    expect(screen.getByTestId('developer-attribution')).toHaveTextContent(DEVELOPER_ATTRIBUTION);
  });

  test('renders loading and empty states cleanly', () => {
    const empty: PanelData = {
      state: LoadingState.Done,
      series: [],
      timeRange: { from: dateTime(), to: dateTime(), raw: { from: 'now-1h', to: 'now' } },
    };
    const { rerender } = render(<CausalPanel {...makePanelProps(empty)} />);
    expect(screen.getByTestId('mock-panel-error-view')).toHaveTextContent('No data');

    rerender(<CausalPanel {...makePanelProps({ ...empty, state: LoadingState.Loading })} />);
    expect(screen.getByTestId('causal-loading-state')).toBeInTheDocument();
  });
});
