import {
  detectChangepoints,
  detectEnsembleAnomalies,
  forecastHoltLinear,
  inferCausalGraph,
  runClientAiBenchmark,
  runClientSideAiAnalysis,
} from './clientAiEngine';
import { ExtractedTelemetry, OpsPulsePanelOptions, TelemetrySeries } from '../types';

function makeSeries(
  id: string,
  name: string,
  metricKey: TelemetrySeries['metricKey'],
  values: number[],
  unit = '%'
): TelemetrySeries {
  const baseMs = Date.parse('2026-11-10T10:00:00Z');
  const points = values.map((value, idx) => ({
    timeMs: baseMs + idx * 60000,
    value,
  }));
  const sum = values.reduce((a, b) => a + b, 0);
  return {
    id,
    name,
    metricKey,
    service: 'api-gateway',
    unit,
    points,
    latest: values[values.length - 1],
    previous: values[values.length - 2] ?? null,
    min: Math.min(...values),
    max: Math.max(...values),
    avg: sum / values.length,
  };
}

const defaultOptions: OpsPulsePanelOptions = {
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
  anomalySensitivity: 2.5,
  forecastHorizon: 6,
  showAnomalyMarkers: true,
  showForecastOverlay: true,
};

describe('Client-Side Causal-Pulse AI Engine', () => {
  test('detectEnsembleAnomalies flags planted outlier spikes via MAD + EWMA + IQR', () => {
    const values = [40, 41, 39, 42, 40, 41, 89, 40, 42, 41, 39, 95, 41, 40];
    const series = makeSeries('s1', 'CPU Usage', 'cpu_usage', values);
    const anomalies = detectEnsembleAnomalies(series, 2.5);

    expect(anomalies.length).toBeGreaterThanOrEqual(2);
    const flaggedValues = anomalies.map((a) => a.value);
    expect(flaggedValues).toContain(89);
    expect(flaggedValues).toContain(95);
    expect(anomalies[0].methods.length).toBeGreaterThanOrEqual(2);
    expect(anomalies[0].consensusScore).toBeGreaterThanOrEqual(0.55);
  });

  test('detectChangepoints identifies upward regime shift onset', () => {
    const values = [
      35, 36, 34, 35, 36, 34, 35, 36,
      64, 66, 65, 67, 66, 65, 68, 66,
    ];
    const series = makeSeries('s2', 'Memory Usage', 'memory_usage', values);
    const shifts = detectChangepoints(series);

    expect(shifts.length).toBeGreaterThanOrEqual(1);
    expect(shifts[0].direction).toBe('upward');
    expect(shifts[0].postMean).toBeGreaterThan(shifts[0].preMean + 20);
  });

  test('inferCausalGraph recovers true lag-1 causal direction X -> Y', () => {
    const n = 40;
    const xVals: number[] = [];
    for (let t = 0; t < n; t++) {
      xVals.push(45 + Math.sin(t / 2.2) * 12 + (t === 18 ? 22 : 0) + (t === 30 ? 20 : 0));
    }
    const yVals: number[] = [];
    for (let t = 0; t < n; t++) {
      const prevX = t >= 1 ? xVals[t - 1] : xVals[0];
      yVals.push(20 + 0.85 * prevX + Math.cos(t / 5) * 0.8);
    }

    const cpu = makeSeries('x', 'cpu_usage', 'cpu_usage', xVals, '%');
    const lat = makeSeries('y', 'api_latency', 'api_latency', yVals, 'ms');
    const { edges, primaryDriver } = inferCausalGraph([cpu, lat], 3);

    const forwardEdge = edges.find((e) => e.sourceMetric === 'cpu_usage' && e.targetMetric === 'api_latency');
    expect(forwardEdge).toBeDefined();
    expect(forwardEdge?.optimalLag).toBe(1);
    expect(forwardEdge?.correlation).toBeGreaterThan(0.75);
    expect(primaryDriver?.metricKey).toBe('cpu_usage');
  });

  test('forecastHoltLinear projects upward trend with widening 95% confidence band and SLA ETA', () => {
    const values = [50, 53, 56, 59, 62, 65, 68, 71];
    const series = makeSeries('s3', 'CPU Usage', 'cpu_usage', values, '%');
    const fc = forecastHoltLinear(series, 6, 75);

    expect(fc).not.toBeNull();
    expect(fc!.points.length).toBe(6);
    expect(fc!.trendSlopePerStep).toBeGreaterThan(2);
    expect(fc!.slaBreachEtaMinutes).not.toBeNull();
    expect(fc!.slaBreachEtaMinutes!).toBeGreaterThan(0);

    const widthFirst = fc!.points[0].upper95 - fc!.points[0].lower95;
    const widthLast = fc!.points[5].upper95 - fc!.points[5].lower95;
    expect(widthLast).toBeGreaterThanOrEqual(widthFirst);
  });

  test('runClientSideAiAnalysis and runClientAiBenchmark produce verified evaluation results', () => {
    const bench = runClientAiBenchmark();
    expect(bench.ensemble.f1).toBeGreaterThanOrEqual(0.8);
    expect(bench.ensemble.f1).toBeGreaterThanOrEqual(bench.standardZScore.f1);
    expect(bench.causalDirectionRecovered).toBe(true);
    expect(bench.discoveredCausalLag).toBe(1);
    expect(bench.changepointErrorSteps).toBeLessThanOrEqual(2);

    const cpu = makeSeries('cpu', 'CPU Usage', 'cpu_usage', [45, 46, 44, 47, 45, 88, 46, 45, 44, 46, 47, 45], '%');
    const telemetry: ExtractedTelemetry = {
      series: [cpu],
      kpis: [
        {
          key: 'cpu_usage',
          label: 'CPU Usage',
          value: 45,
          unit: '%',
          deltaPct: 0,
          min: 44,
          max: 88,
          avg: 48.5,
          threshold: 75,
          status: 'normal',
          sparkline: [45, 88, 45],
        },
      ],
      services: [],
      incidents: [],
      overview: {
        overallStatus: 'healthy',
        healthScore: 95,
        activeIncidents: 0,
        totalIncidents: 0,
        healthyServices: 1,
        degradedServices: 0,
        criticalServices: 0,
        totalServices: 1,
        lastUpdated: '2026-11-10T10:12:00Z',
      },
      hasAnyData: true,
      hasTimeSeries: true,
      timeRange: { from: '2026-11-10T10:00:00Z', to: '2026-11-10T10:12:00Z' },
    };

    const report = runClientSideAiAnalysis(telemetry, defaultOptions);
    expect(report.anomalies.length).toBeGreaterThanOrEqual(1);
    expect(report.asAiResponse.meta.isClientSideAi).toBe(true);
    expect(report.asAiResponse.meta.provider).toBe('opspulse-client-ai');
  });
});
