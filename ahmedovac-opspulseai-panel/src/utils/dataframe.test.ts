import { dateTime, FieldType, LoadingState, PanelData, toDataFrame } from '@grafana/data';
import { OpsPulsePanelOptions } from '../types';
import { buildAiPayload, extractTelemetryFromData, formatMetricValue } from './dataframe';

const DEFAULT_OPTIONS: OpsPulsePanelOptions = {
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
};

describe('dataframe extraction utilities', () => {
  test('parses long timeseries_table DataFrames produced from CSV/table queries', () => {
    const frame = toDataFrame({
      refId: 'A',
      name: 'timeseries',
      meta: { custom: { opspulseKind: 'timeseries_table' } },
      fields: [
        { name: 'time', type: FieldType.time, values: [1700000000000, 1700000060000, 1700000000000] },
        { name: 'service', type: FieldType.string, values: ['api-gateway', 'api-gateway', 'api-gateway'] },
        { name: 'metric', type: FieldType.string, values: ['cpu_usage', 'cpu_usage', 'error_rate'] },
        { name: 'value', type: FieldType.number, values: [60.5, 88.2, 2.4] },
        { name: 'unit', type: FieldType.string, values: ['percent', 'percent', 'percent'] },
      ],
    });

    const data: PanelData = {
      state: LoadingState.Done,
      series: [frame],
      timeRange: {
        from: dateTime(1700000000000),
        to: dateTime(1700000060000),
        raw: { from: 'now-1h', to: 'now' },
      },
    };

    const extracted = extractTelemetryFromData(data, DEFAULT_OPTIONS);
    expect(extracted.hasAnyData).toBe(true);
    expect(extracted.series).toHaveLength(2);

    const cpuKpi = extracted.kpis.find((k) => k.key === 'cpu_usage');
    expect(cpuKpi?.value).toBeCloseTo(88.2, 2);
    expect(cpuKpi?.status).toBe('critical');

    const errKpi = extracted.kpis.find((k) => k.key === 'error_rate');
    expect(errKpi?.value).toBeCloseTo(2.4, 2);
    expect(errKpi?.status).toBe('critical');

    const aiPayload = buildAiPayload(extracted, DEFAULT_OPTIONS);
    expect(aiPayload.kpis.cpu_usage).toBe(88.2);
    expect(aiPayload.series).toHaveLength(2);
  });

  test('formatMetricValue formats units cleanly and handles null safely', () => {
    expect(formatMetricValue(null, '%')).toBe('—');
    expect(formatMetricValue(1234.6, 'req/s')).toBe('1,235 req/s');
    expect(formatMetricValue(84.123, 'ms')).toBe('84.1 ms');
    expect(formatMetricValue(45.678, '%')).toBe('45.68%');
  });
});
