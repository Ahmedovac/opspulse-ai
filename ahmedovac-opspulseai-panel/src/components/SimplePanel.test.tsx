import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  dateTime,
  FieldType,
  LoadingState,
  PanelData,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { DEVELOPER_ATTRIBUTION } from '../constants';
import { OpsPulsePanelOptions } from '../types';
import { SimplePanel } from './SimplePanel';

const mockPost = jest.fn();

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  PanelDataErrorView: ({ data }: { data: PanelData }) => (
    <div data-testid="mock-panel-error-view">
      {data.series.length === 0 ? 'No data' : 'Error'}
    </div>
  ),
  getBackendSrv: () => ({
    post: mockPost,
  }),
  getDataSourceSrv: () => ({
    getList: () => [{ uid: 'opspulse-ds', type: 'ahmedovac-opspulse-datasource' }],
  }),
}));

function makeOptions(overrides: Partial<OpsPulsePanelOptions> = {}): OpsPulsePanelOptions {
  return {
    accentColor: '#38bdf8',
    cpuWarningThreshold: 75,
    memoryWarningThreshold: 80,
    errorRateThreshold: 2.0,
    showOverview: true,
    showKpis: true,
    showChart: true,
    showServices: true,
    showIncidents: true,
    showAiAnalysis: true,
    chartDisplayMode: 'area',
    aiGatewayUrl: '',
    ...overrides,
  };
}

function makeRichPanelData(): PanelData {
  const t1 = Date.parse('2026-11-10T10:00:00Z');
  const t2 = Date.parse('2026-11-10T10:05:00Z');

  const cpuFrame = toDataFrame({
    refId: 'A',
    name: 'cluster-all:cpu_usage',
    fields: [
      { name: 'time', type: FieldType.time, values: [t1, t2] },
      {
        name: 'cpu_usage',
        type: FieldType.number,
        values: [52.0, 84.5],
        labels: { metric: 'cpu_usage', service: 'cluster-all' },
        config: { unit: 'percent', displayNameFromDS: 'CPU Usage' },
      },
    ],
  });

  const memFrame = toDataFrame({
    refId: 'A',
    name: 'cluster-all:memory_usage',
    fields: [
      { name: 'time', type: FieldType.time, values: [t1, t2] },
      {
        name: 'memory_usage',
        type: FieldType.number,
        values: [64.0, 71.2],
        labels: { metric: 'memory_usage', service: 'cluster-all' },
        config: { unit: 'percent', displayNameFromDS: 'Memory Usage' },
      },
    ],
  });

  const latFrame = toDataFrame({
    refId: 'A',
    name: 'cluster-all:api_latency',
    fields: [
      { name: 'time', type: FieldType.time, values: [t1, t2] },
      {
        name: 'api_latency',
        type: FieldType.number,
        values: [88.0, 145.0],
        labels: { metric: 'api_latency', service: 'cluster-all' },
        config: { unit: 'ms', displayNameFromDS: 'API Latency (p95)' },
      },
    ],
  });

  const errFrame = toDataFrame({
    refId: 'A',
    name: 'cluster-all:error_rate',
    fields: [
      { name: 'time', type: FieldType.time, values: [t1, t2] },
      {
        name: 'error_rate',
        type: FieldType.number,
        values: [0.5, 3.2],
        labels: { metric: 'error_rate', service: 'cluster-all' },
        config: { unit: 'percent', displayNameFromDS: 'Error Rate' },
      },
    ],
  });

  const rpsFrame = toDataFrame({
    refId: 'A',
    name: 'cluster-all:request_throughput',
    fields: [
      { name: 'time', type: FieldType.time, values: [t1, t2] },
      {
        name: 'request_throughput',
        type: FieldType.number,
        values: [1400, 1850],
        labels: { metric: 'request_throughput', service: 'cluster-all' },
        config: { unit: 'reqps', displayNameFromDS: 'Request Throughput' },
      },
    ],
  });

  const servicesFrame = toDataFrame({
    refId: 'B',
    name: 'services',
    meta: { custom: { opspulseKind: 'services' } },
    fields: [
      { name: 'service', type: FieldType.string, values: ['api-gateway', 'inference-worker'] },
      { name: 'status', type: FieldType.string, values: ['healthy', 'critical'] },
      { name: 'region', type: FieldType.string, values: ['us-east-1', 'us-east-1'] },
      { name: 'cpu_usage', type: FieldType.number, values: [48.0, 91.2] },
      { name: 'memory_usage', type: FieldType.number, values: [60.0, 86.5] },
      { name: 'api_latency_ms', type: FieldType.number, values: [72.0, 320.0] },
      { name: 'error_rate_pct', type: FieldType.number, values: [0.4, 4.5] },
      { name: 'throughput_rps', type: FieldType.number, values: [1450, 400] },
      { name: 'uptime_pct', type: FieldType.number, values: [99.98, 99.79] },
      { name: 'last_updated', type: FieldType.time, values: [t2, t2] },
    ],
  });

  const incidentsFrame = toDataFrame({
    refId: 'C',
    name: 'incidents',
    meta: { custom: { opspulseKind: 'incidents' } },
    fields: [
      { name: 'id', type: FieldType.string, values: ['INC-1001'] },
      { name: 'timestamp', type: FieldType.time, values: [t2] },
      { name: 'resolved_at', type: FieldType.time, values: [null] },
      { name: 'severity', type: FieldType.string, values: ['critical'] },
      { name: 'status', type: FieldType.string, values: ['active'] },
      { name: 'service', type: FieldType.string, values: ['inference-worker'] },
      { name: 'title', type: FieldType.string, values: ['Inference Worker saturation'] },
      { name: 'summary', type: FieldType.string, values: ['CPU and 5xx spike detected'] },
      { name: 'affected_metric', type: FieldType.string, values: ['error_rate'] },
      { name: 'peak_value', type: FieldType.number, values: [4.5] },
      { name: 'duration_minutes', type: FieldType.number, values: [8] },
    ],
  });

  return {
    state: LoadingState.Done,
    series: [cpuFrame, memFrame, latFrame, errFrame, rpsFrame, servicesFrame, incidentsFrame],
    timeRange: {
      from: dateTime(t1),
      to: dateTime(t2),
      raw: { from: 'now-6h', to: 'now' },
    },
  };
}

function makePanelProps(data: PanelData, options = makeOptions()): PanelProps<OpsPulsePanelOptions> {
  return {
    id: 1,
    data,
    timeRange: data.timeRange,
    timeZone: 'utc',
    options,
    onOptionsChange: jest.fn(),
    fieldConfig: { defaults: {}, overrides: [] },
    onFieldConfigChange: jest.fn(),
    transparent: false,
    width: 1100,
    height: 900,
    replaceVariables: (v) => v,
    eventBus: { subscribe: jest.fn(), publish: jest.fn() } as unknown as PanelProps['eventBus'],
    renderCounter: 0,
    title: 'OpsPulse AI',
    onChangeTimeRange: jest.fn(),
  };
}

describe('OpsPulse AI Panel', () => {
  beforeEach(() => {
    mockPost.mockReset();
  });

  test('renders real Grafana DataFrames across KPIs, services, incidents, and attribution', () => {
    render(<SimplePanel {...makePanelProps(makeRichPanelData())} />);

    expect(screen.getByTestId('overview-status-badge')).toHaveTextContent('System CRITICAL');
    expect(screen.getByTestId('kpi-value-cpu_usage')).toHaveTextContent('84.50%');
    expect(screen.getByTestId('kpi-value-memory_usage')).toHaveTextContent('71.20%');
    expect(screen.getByTestId('kpi-value-api_latency')).toHaveTextContent('145.0 ms');
    expect(screen.getByTestId('kpi-value-error_rate')).toHaveTextContent('3.20%');
    expect(screen.getByTestId('kpi-value-request_throughput')).toHaveTextContent('1,850 req/s');

    expect(screen.getByTestId('opspulse-services')).toHaveTextContent('inference-worker');
    expect(screen.getByTestId('opspulse-incidents')).toHaveTextContent('INC-1001');
    expect(screen.getByTestId('client-ai-badge')).toHaveTextContent('CLIENT-SIDE CAUSAL-PULSE AI');
    expect(screen.getByTestId('client-ai-summary')).toHaveTextContent('In-browser Causal-Pulse AI scanned');
    expect(screen.getByTestId('developer-attribution')).toHaveTextContent(DEVELOPER_ATTRIBUTION);
    expect(screen.getByTestId('developer-attribution')).toHaveTextContent('Developed by Atahan Timuray & Ahmet Akif Öcal');
  });

  test('handles empty data and loading states cleanly', () => {
    const emptyData: PanelData = {
      state: LoadingState.Done,
      series: [],
      timeRange: makeRichPanelData().timeRange,
    };
    const { rerender } = render(<SimplePanel {...makePanelProps(emptyData)} />);
    expect(screen.getByTestId('mock-panel-error-view')).toHaveTextContent('No data');

    const loadingData: PanelData = {
      ...emptyData,
      state: LoadingState.Loading,
    };
    rerender(<SimplePanel {...makePanelProps(loadingData)} />);
    expect(screen.getByTestId('opspulse-loading-state')).toBeInTheDocument();
  });

  test('respects section visibility options', () => {
    render(
      <SimplePanel
        {...makePanelProps(
          makeRichPanelData(),
          makeOptions({
            showChart: false,
            showIncidents: false,
            showServices: false,
            showAiAnalysis: false,
          })
        )}
      />
    );

    expect(screen.getByTestId('opspulse-overview')).toBeInTheDocument();
    expect(screen.getByTestId('opspulse-kpi-grid')).toBeInTheDocument();
    expect(screen.queryByTestId('opspulse-chart')).not.toBeInTheDocument();
    expect(screen.queryByTestId('opspulse-incidents')).not.toBeInTheDocument();
    expect(screen.queryByTestId('opspulse-services')).not.toBeInTheDocument();
    expect(screen.queryByTestId('opspulse-ai-section')).not.toBeInTheDocument();
  });

  test('triggers AI analysis with measured DataFrame payload and displays structured response', async () => {
    mockPost.mockResolvedValueOnce({
      analysis: {
        incidentSummary: 'Observed CPU 84.5% and Error Rate 3.2% alongside active INC-1001.',
        severity: 'critical',
        measuredFindings: [
          { metric: 'cpu_usage', observation: '84.5% exceeds 75% threshold.', thresholdBreached: true },
        ],
        detectedAnomalies: [
          { metric: 'error_rate', description: 'Elevated 5xx rate', evidence: '3.2%', severity: 'high' },
        ],
        possibleRootCauses: [
          {
            hypothesis: 'Inference worker saturation may be causing upstream errors.',
            confidence: 'medium',
            supportingEvidence: 'inference-worker at 91.2% CPU',
            verificationStep: 'Check worker logs and queue depth.',
            confirmed: false,
          },
        ],
        recommendedActions: [
          { priority: 'immediate', action: 'Scale inference-worker replicas', rationale: 'CPU above 90%' },
        ],
        riskAssessment: {
          overallRisk: 'critical',
          impactScope: 'inference-worker',
          trend: 'degrading',
          dataCompleteness: 'partial',
        },
        limitations: ['Logs not included in telemetry snapshot.'],
      },
      meta: {
        provider: 'openrouter',
        model: 'openrouter/free',
        requestedModel: 'openrouter/free',
        freeOnly: true,
        isRealLlm: true,
        analyzedAt: '2026-11-10T10:06:00Z',
        latencyMs: 420,
        fallbackUsed: false,
      },
    });

    render(<SimplePanel {...makePanelProps(makeRichPanelData())} />);
    fireEvent.click(screen.getByTestId('analyze-ai-button'));

    await waitFor(() => {
      expect(screen.getByTestId('ai-analysis-results')).toBeInTheDocument();
    });

    expect(screen.getByTestId('ai-mode-badge')).toHaveTextContent('OPENROUTER FREE LLM · openrouter · openrouter/free');

    expect(mockPost).toHaveBeenCalledWith(
      '/api/datasources/uid/opspulse-ds/resources/ai/analyze',
      expect.objectContaining({
        kpis: expect.objectContaining({ cpu_usage: 84.5, error_rate: 3.2 }),
      }),
      expect.any(Object)
    );
    expect(screen.getByTestId('ai-analysis-results')).toHaveTextContent('unconfirmed hypothesis');
  });

  test('displays AI gateway error cleanly and allows explicit non-LLM local fallback demo', async () => {
    mockPost
      .mockRejectedValueOnce({ data: { message: 'OPENROUTER_API_KEY is not configured' } })
      .mockResolvedValueOnce({
        analysis: {
          incidentSummary: 'Local statistical fallback (non-LLM): observed 1 breach.',
          severity: 'high',
          measuredFindings: [
            { metric: 'cpu_usage', observation: 'Measured CPU utilization is 84.5%.', thresholdBreached: true },
          ],
          detectedAnomalies: [],
          possibleRootCauses: [],
          recommendedActions: [],
          riskAssessment: {
            overallRisk: 'high',
            impactScope: 'inference-worker',
            trend: 'unknown',
            dataCompleteness: 'partial',
          },
          limitations: ['LOCAL FALLBACK MODE (NON-LLM): Not genuine AI inference.'],
        },
        meta: {
          provider: 'local-statistical-fallback',
          model: 'deterministic-rules-v1',
          isRealLlm: false,
          fallbackUsed: true,
          notice:
            'OPENROUTER_API_KEY is not configured. Displaying deterministic local statistical fallback (NOT genuine LLM inference).',
          analyzedAt: '2026-11-10T10:07:00Z',
          latencyMs: 1,
        },
      });

    render(<SimplePanel {...makePanelProps(makeRichPanelData())} />);
    fireEvent.click(screen.getByTestId('analyze-ai-button'));

    await waitFor(() => {
      expect(screen.getByTestId('ai-error-banner')).toHaveTextContent('OPENROUTER_API_KEY is not configured');
    });

    const fallbackBtn = screen.getByTestId('analyze-fallback-button');
    fireEvent.click(fallbackBtn);

    await waitFor(() => {
      expect(screen.getByTestId('ai-fallback-banner')).toHaveTextContent('NOT genuine LLM inference');
    });

    expect(screen.getByTestId('ai-mode-badge')).toHaveTextContent('LOCAL FALLBACK (Non-LLM)');
    expect(mockPost).toHaveBeenLastCalledWith(
      '/api/datasources/uid/opspulse-ds/resources/ai/analyze',
      expect.objectContaining({ demoFallback: true }),
      expect.any(Object)
    );
  });

  test('displays OpenRouter 429 rate-limit diagnostic message without claiming real LLM success', async () => {
    mockPost.mockRejectedValueOnce({
      status: 429,
      data: {
        error: 'upstream_rate_limited',
        message: 'OpenRouter free-tier rate limit reached (HTTP 429). Retry after ~15s or switch to Local Fallback Demo (Non-LLM).',
      },
    });

    render(<SimplePanel {...makePanelProps(makeRichPanelData())} />);
    fireEvent.click(screen.getByTestId('analyze-ai-button'));

    await waitFor(() => {
      expect(screen.getByTestId('ai-error-banner')).toHaveTextContent('OpenRouter free-tier rate limit reached (HTTP 429)');
    });
    expect(screen.getByTestId('analyze-fallback-button')).toBeInTheDocument();
    expect(screen.queryByTestId('ai-analysis-results')).not.toBeInTheDocument();
  });

  test('switches to Client-Side ML Details tab without needing external API key', () => {
    render(<SimplePanel {...makePanelProps(makeRichPanelData())} />);
    fireEvent.click(screen.getByTestId('ai-tab-client'));
    expect(screen.getByTestId('client-ai-summary')).toHaveTextContent('Top Ensemble Anomalies');
    expect(screen.getByTestId('client-ai-summary')).toHaveTextContent('Causal Lead-Lag Edges (Granger)');
  });
});
