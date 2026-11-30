# OpsPulse AI Panel (`ahmedovac-opspulseai-panel`)

Grafana 13.2+ primary visualization and hybrid AI incident intelligence panel built with React 19 and TypeScript.

> **Authors**: Developed by Atahan Timuray & Ahmet Akif Öcal (MIS 233.01, Boğaziçi University)

## Capabilities
- **Real DataFrame Rendering**: System overview banner, 5 KPI sparkline cards, interactive SVG time-series chart (`Area` / `Line` / `Bars`) with double-click metric isolation and hover crosshair tooltip, service health matrix, and severity-filtered incident timeline.
- **Client-Side Causal-Pulse AI**: In-browser 4-stage pipeline (`src/utils/clientAiEngine.ts`) performing MAD+EWMA+IQR ensemble anomaly detection, CUSUM regime-shift backtracking, Granger lag-aware causal graph inference, and Holt linear forecasting with 95% confidence cones.
- **Hybrid OpenRouter Free LLM**: Optional server-side LLM synthesis via the datasource backend proxy, with explicit Non-LLM local fallback diagnostics.
- **CSV / JSON Export & 15+ Panel Options**: Configurable accent color, warning thresholds, chart display mode, AI sensitivity, forecast horizon, and section toggles.

## Local Development & Verification

```bash
npm ci
npm run typecheck
npm run lint
npm run test:ci
npm run build
```
