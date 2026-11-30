import { PanelPlugin } from '@grafana/data';
import { SimplePanel } from './components/SimplePanel';
import { OpsPulsePanelOptions } from './types';

export const plugin = new PanelPlugin<OpsPulsePanelOptions>(SimplePanel).setPanelOptions((builder) => {
  return builder
    .addColorPicker({
      path: 'accentColor',
      name: 'Primary accent color',
      description: 'Accent color used across KPI indicators, highlights, and primary series',
      defaultValue: '#38bdf8',
    })
    .addNumberInput({
      path: 'cpuWarningThreshold',
      name: 'CPU warning threshold (%)',
      description: 'CPU percentage at which KPI and chart warn',
      defaultValue: 75,
      settings: { min: 1, max: 100, step: 1 },
    })
    .addNumberInput({
      path: 'memoryWarningThreshold',
      name: 'Memory warning threshold (%)',
      description: 'Memory percentage at which KPI and chart warn',
      defaultValue: 80,
      settings: { min: 1, max: 100, step: 1 },
    })
    .addNumberInput({
      path: 'errorRateThreshold',
      name: 'Error-rate warning threshold (%)',
      description: 'Error rate percentage at which KPI and chart warn',
      defaultValue: 2.0,
      settings: { min: 0.1, max: 100, step: 0.1 },
    })
    .addRadio({
      path: 'chartDisplayMode',
      name: 'Chart display mode',
      defaultValue: 'area',
      settings: {
        options: [
          { value: 'area', label: 'Area' },
          { value: 'line', label: 'Line' },
          { value: 'bars', label: 'Bars' },
        ],
      },
    })
    .addBooleanSwitch({
      path: 'showOverview',
      name: 'Show System Health overview',
      defaultValue: true,
    })
    .addBooleanSwitch({
      path: 'showKpis',
      name: 'Show KPI cards',
      defaultValue: true,
    })
    .addBooleanSwitch({
      path: 'showChart',
      name: 'Show time-series performance chart',
      defaultValue: true,
    })
    .addBooleanSwitch({
      path: 'showServices',
      name: 'Show service health indicators',
      defaultValue: true,
    })
    .addBooleanSwitch({
      path: 'showIncidents',
      name: 'Show incident timeline',
      defaultValue: true,
    })
    .addBooleanSwitch({
      path: 'showAiAnalysis',
      name: 'Show AI analysis section',
      defaultValue: true,
    })
    .addNumberInput({
      path: 'anomalySensitivity',
      name: 'Client AI anomaly sensitivity (sigma)',
      description: 'Modified Z-Score / EWMA threshold sensitivity (1.5 - 4.0)',
      defaultValue: 2.5,
      settings: { min: 1.5, max: 4.0, step: 0.1 },
    })
    .addNumberInput({
      path: 'forecastHorizon',
      name: 'Client AI forecast horizon (steps)',
      description: 'Number of future intervals projected by Holt linear smoothing (3 - 12)',
      defaultValue: 6,
      settings: { min: 3, max: 12, step: 1 },
    })
    .addBooleanSwitch({
      path: 'showAnomalyMarkers',
      name: 'Highlight AI anomaly markers on chart',
      defaultValue: true,
    })
    .addBooleanSwitch({
      path: 'showForecastOverlay',
      name: 'Show Holt forecast cone on single-metric chart',
      defaultValue: true,
    })
    .addTextInput({
      path: 'aiGatewayUrl',
      name: 'AI Gateway override URL (optional)',
      description:
        'Leave empty to proxy through the OpsPulse datasource backend (/resources/ai/analyze). Set e.g. http://localhost:4001 only if using an unrelated datasource.',
      defaultValue: '',
    });
});
