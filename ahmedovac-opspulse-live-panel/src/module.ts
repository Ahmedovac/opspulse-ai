import { PanelPlugin } from '@grafana/data';
import { LivePanel } from './components/LivePanel';
import { LivePanelOptions } from './types';

export const plugin = new PanelPlugin<LivePanelOptions>(LivePanel).setPanelOptions((builder) => {
  return builder
    .addTextInput({
      path: 'wsUrl',
      name: 'WebSocket Stream URL',
      description: 'Live telemetry WebSocket endpoint (default ws://localhost:4000/ws/telemetry)',
      defaultValue: 'ws://localhost:4000/ws/telemetry',
    })
    .addTextInput({
      path: 'serviceFilter',
      name: 'Service Filter',
      description: 'Target service name or "all" for full cluster stream',
      defaultValue: 'all',
    })
    .addNumberInput({
      path: 'streamIntervalMs',
      name: 'Stream Interval (ms)',
      description: 'WebSocket server push cadence in milliseconds (250 - 10000)',
      defaultValue: 1000,
      settings: { min: 250, max: 10000, step: 250 },
    })
    .addBooleanSwitch({
      path: 'autoConnect',
      name: 'Auto-connect WebSocket stream',
      defaultValue: true,
    })
    .addColorPicker({
      path: 'accentColor',
      name: 'Primary Accent Color',
      defaultValue: '#22d3ee',
    })
    .addBooleanSwitch({
      path: 'showTopology',
      name: 'Show interactive service topology graph',
      defaultValue: true,
    })
    .addBooleanSwitch({
      path: 'showLiveFeed',
      name: 'Show live event & spike feed',
      defaultValue: true,
    })
    .addNumberInput({
      path: 'maxFeedItems',
      name: 'Max live feed entries',
      defaultValue: 15,
      settings: { min: 5, max: 50, step: 1 },
    });
});
