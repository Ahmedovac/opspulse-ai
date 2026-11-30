import { PanelPlugin } from '@grafana/data';
import { CausalPanel } from './components/CausalPanel';
import { CausalPanelOptions } from './types';

export const plugin = new PanelPlugin<CausalPanelOptions>(CausalPanel).setPanelOptions((builder) => {
  return builder
    .addColorPicker({
      path: 'accentColor',
      name: 'Primary Accent Color',
      defaultValue: '#a78bfa',
    })
    .addNumberInput({
      path: 'anomalySensitivity',
      name: 'Anomaly Sensitivity (sigma)',
      description: 'Modified Z-Score / EWMA sensitivity threshold (1.5 - 4.0)',
      defaultValue: 2.5,
      settings: { min: 1.5, max: 4.0, step: 0.1 },
    })
    .addNumberInput({
      path: 'forecastHorizon',
      name: 'Forecast Horizon (steps)',
      description: 'Number of future intervals projected by Holt linear smoothing (3 - 12)',
      defaultValue: 6,
      settings: { min: 3, max: 12, step: 1 },
    })
    .addNumberInput({
      path: 'warningThreshold',
      name: 'SLA Warning Threshold',
      description: 'Threshold used to compute Time-to-SLA-Breach ETA',
      defaultValue: 75,
      settings: { min: 1, max: 10000, step: 1 },
    })
    .addBooleanSwitch({
      path: 'showCausalMatrix',
      name: 'Show Granger Causal Lead-Lag Matrix',
      defaultValue: true,
    })
    .addBooleanSwitch({
      path: 'showForecastStudio',
      name: 'Show Holt Forecast & 95% Prediction Band',
      defaultValue: true,
    })
    .addBooleanSwitch({
      path: 'showWhatIfSimulator',
      name: 'Show Interactive What-If Simulator',
      defaultValue: true,
    });
});
