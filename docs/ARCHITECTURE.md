# OpsPulse AI — System Architecture

## Overview

OpsPulse AI is an end-to-end infrastructure monitoring, real-time WebSocket streaming, and hybrid AI incident intelligence platform built inside **Grafana 13.2.4**. It unifies a custom Go+React backend datasource plugin, **three custom React 19 / TypeScript panel plugins**, a deterministic REST + RFC 6455 WebSocket telemetry service, and a free-only OpenRouter AI Gateway.

```mermaid
flowchart LR
  subgraph Browser["Browser (Grafana UI :3000)"]
    MainPanel["OpsPulse AI Panel\n(Client-Side Causal-Pulse AI + Hybrid UI)"]
    LivePanel["OpsPulse Live Topology Panel\n(WebSocket Client + SVG Graph)"]
    CausalPanel["OpsPulse Causal & Forecast Studio\n(Works on OpsPulse DS + TestData DB)"]
  end

  subgraph DockerNet["Docker Compose Network"]
    Grafana["Grafana 13.2.4 Server\n(Multi-stage Built Image)"]
    DS["OpsPulse Datasource\nGo Backend (gpx_opspulse) + RxJS WS"]
    MockAPI["Mock API & WS Server (:4000)\nREST (JSON/CSV) + /ws/telemetry"]
    AIGW["AI Gateway (:4001)\nFree-Only OpenRouter Service"]
  end

  OpenRouter["OpenRouter API\n(https://openrouter.ai/api/v1)"]

  MainPanel -->|"Grafana /api/ds/query"| Grafana
  CausalPanel -->|"Grafana /api/ds/query (OpsPulse + TestData DB)"| Grafana
  LivePanel <-->|"RFC 6455 WebSocket (/ws/telemetry)"| MockAPI
  MainPanel -->|"POST /resources/ai/analyze"| Grafana
  Grafana -->|"gRPC Plugin SDK"| DS
  DS -->|"HTTP GET + X-API-Key (JSON/CSV/EMA/Delta)"| MockAPI
  DS <-->|"RxJS WebSocket (live_stream)"| MockAPI
  DS -->|"CallResource POST /api/analyze"| AIGW
  AIGW -->|"HTTPS POST + OPENROUTER_API_KEY"| OpenRouter
```

## Component Responsibilities

### 1. Mock REST API & RFC 6455 WebSocket Server (`services/mock-api`)
- **Runtime**: Node.js 26 (`node:26-alpine`), zero external dependencies.
- **REST Endpoints (`/api/v1/*`)**: Supports JSON and RFC 4180 CSV across `timeseries` (with `moving_avg`, `ema`, `delta` aggregations), `services`, `incidents` (with `severity` filter), `overview`, and `topology`, secured by `OPSPULSE_API_KEY`.
- **RFC 6455 WebSocket Server (`src/wsServer.js`, `/ws/telemetry`)**: Pure Node.js handshake, frame codec, per-client `subscribe` filtering, periodic `telemetry_tick` push (cluster KPIs, 5 service snapshots, 4 directed `topologyEdges`, active alerts), and live `inject_spike` / `clear_spikes` chaos simulation.

### 2. OpsPulse Datasource Plugin (`ahmedovac-opspulse-datasource`)
- **Plugin ID**: `ahmedovac-opspulse-datasource` (`type: datasource`, `backend: true`).
- **Go Backend (`pkg/`)**: Implements `QueryData`, `CheckHealth`, `CallResource` (`ai/analyze`, `ai/health`), and `Dispose`, forwarding `aggregation`, `window`, and `severity` parameters while isolating `apiKey` in `secureJsonData`.
- **Frontend (`src/`)**: Overrides `query()` in `src/datasource.ts` with an RxJS `Observable` WebSocket stream for `live_stream` queries while delegating historical queries to `DataSourceWithBackend`.

### 3. Primary OpsPulse AI Panel (`ahmedovac-opspulseai-panel`)
- **Plugin ID**: `ahmedovac-opspulseai-panel`.
- **Client-Side AI (`src/utils/clientAiEngine.ts`)**: Runs 4-stage `Causal-Pulse v1` directly on `PanelData.series` in browser JS (MAD+EWMA+IQR anomalies, CUSUM changepoints, Granger lag-aware causal graph, Holt forecasting + 95% confidence cone), visualized directly inside `PerformanceChart.tsx` and `AiAnalysisPanel.tsx` alongside optional OpenRouter LLM synthesis.
- **Visible Attribution**: `"Developed by Atahan Timuray & Ahmet Akif Öcal"` (`src/constants.ts`).

### 4. Additional Custom Panel #2: Live WebSocket Topology (`ahmedovac-opspulse-live-panel`)
- **Plugin ID**: `ahmedovac-opspulse-live-panel`.
- Maintains a live WebSocket stream to `/ws/telemetry`, renders a clickable 5-node microservice dependency SVG graph with live RPS/latency edges, live cluster sparkline, event/alert feed, Pause/Resume/Reconnect controls, and **Inject Live Chaos Spike** trigger.

### 5. Additional Custom Panel #3: Causal & Forecast Studio (`ahmedovac-opspulse-causal-panel`)
- **Plugin ID**: `ahmedovac-opspulse-causal-panel`.
- Datasource-agnostic studio working on both `OpsPulse` and Grafana's built-in `TestData DB` (`uid: trlxrdZVk`), featuring a Holt 95% confidence band chart, Granger causal matrix, and interactive **What-If Load Multiplier** & **Anomaly Sensitivity** sliders.

### 6. Multi-Stage Docker Build (`infrastructure/grafana/Dockerfile`)
- Compiles the Go backend binary (`golang:1.26-alpine`) and all 4 Webpack/TypeScript plugins (`node:24-slim`) inside Docker, copying all built artifacts into `grafana/grafana-enterprise:13.2.4`.
