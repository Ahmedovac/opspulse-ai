# OpsPulse AI — Grafana Observability, WebSocket Streaming & Causal-Pulse AI Suite

**OpsPulse AI** is a full-stack infrastructure monitoring, real-time WebSocket streaming, and hybrid AI incident intelligence platform built for **Grafana 13.2.4** (MIS 233.01 Final Project, Boğaziçi University).

> **Group & Mandatory Student Attribution**:
> - **Group Members**: **Atahan Timuray** & **Ahmet Akif Öcal**
> - **Visible UI Attribution**: Every custom plugin displays **`"Developed by Atahan Timuray & Ahmet Akif Öcal"`** in its visible footer (`src/constants.ts`) and `info.author.name` (`src/plugin.json`).

---

## Explicit Bonus Claim Matrix (MIS 233.01 Grading Rubric)

Per the assignment instruction (*"If you think you deserve a bonus, please indicate it in the documentation"*), every bonus category implemented in this repository is mapped below:

| Rubric Category | Points | Concrete Implementation & Evidence |
| --- | --- | --- |
| **Required Baseline (Plugin loads + student name visible)** | **90%** | All 4 plugins build cleanly, load in Grafana 13.2.4, and visibly render `"Developed by Atahan Timuray & Ahmet Akif Öcal"` (`data-testid="developer-attribution"`). |
| **Datasource usage** | **+1** | Built-in `TestData DB` (`uid: trlxrdZVk`) is provisioned and bound to Panel #8 (`ahmedovac-opspulse-causal-panel`) on the default dashboard, proving compatibility with existing Grafana datasources. |
| **Datasource ops** | **+5** | Multi-endpoint REST (`timeseries`, `services`, `incidents`, `overview`, `custom`), JSON + RFC 4180 CSV wire formats, `time_series` + `table` frame conversion, server-side `moving_avg` / `ema` / `delta` aggregations, incident `severity` filtering, `$service`/`$metric` templating, `secureJsonData` API key, `CallResource` AI proxy, and structured HTTP/timeout error handling. |
| **Datasource add** | **+5** | Full custom Grafana backend datasource plugin (`ahmedovac-opspulse-datasource`) with Go SDK backend (`pkg/`) + React/TS `ConfigEditor` & `QueryEditor`. |
| **Panel ops** | **+15** | Real DataFrame rendering, 5 KPI cards with sparklines & threshold bars, interactive SVG chart (`Area`/`Line`/`Bars`), hover crosshair tooltip, double-click metric isolation, AI anomaly markers, Holt forecast cone overlay, CSV/JSON client-side export, service health matrix, severity-filtered incident timeline, and 15+ Grafana panel options. |
| **Additional panel** | **+2** | **Two** additional standalone custom panel plugins beyond the primary panel: `ahmedovac-opspulse-live-panel` (Live WebSocket Topology & Chaos Stream) and `ahmedovac-opspulse-causal-panel` (Causal Lead-Lag & Holt Forecast Studio). |
| **AI (Client-Side JS + Hybrid)** | **+10** | Original 4-stage **Client-Side Causal-Pulse AI** running directly in browser JS on Grafana `PanelData` (`clientAiEngine.ts` & `causalEngine.ts`): MAD+EWMA+IQR Ensemble Anomaly Detection, CUSUM Changepoint Backtracking, Lag-Aware Granger Causal Graph Inference, and Grid-Optimized Holt Forecasting + 95% Prediction Intervals & What-If Simulator — paired with a free-only OpenRouter LLM synthesis gateway. |
| **WebSocket** | **+5** | Zero-dependency RFC 6455 WebSocket server (`services/mock-api/src/wsServer.js` at `/ws/telemetry`) supporting bidirectional `subscribe`, `inject_spike`, `clear_spikes`, and `ping/pong`, consumed by both `ahmedovac-opspulse-datasource` (`live_stream` RxJS `Observable`) and `ahmedovac-opspulse-live-panel`. |
| **YouTube** | **+1** | Demo video published on YouTube: https://youtu.be/3oE3ciSTatQ |
| **GitHub** | **+1** | Public Git repository (`https://github.com/Ahmedovac/opspulse-ai`). |
| **Documentation** | **+1** | Complete `README.md`, [`docs/AI_METHODOLOGY.md`](./docs/AI_METHODOLOGY.md), [`docs/BONUS_GUIDE.md`](./docs/BONUS_GUIDE.md), [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md), [`docs/DEMO.md`](./docs/DEMO.md), [`docs/SCREENSHOT_CHECKLIST.md`](./docs/SCREENSHOT_CHECKLIST.md), and [`docs/VALIDATION_REPORT.md`](./docs/VALIDATION_REPORT.md). |
| **Good code** | **+3** | Strict TypeScript (`tsc --noEmit` 0 errors), ESLint (`0 errors, 0 warnings` across all 4 plugins), modular pure functions, and zero secrets in frontend code. |
| **Test** | **+1** | Unit & integration tests across all 6 components: Mock API HTTP+WebSocket tests (`node:test`), AI Gateway tests (`node:test`), Go backend tests (`go test`), Jest suites in all 4 plugins, Playwright `@grafana/plugin-e2e` suites, and `scripts/verify-runtime.mjs`. |
| **VBB (Very Big Bonus)** | **Qualitative** | Research-grade client-side statistical/causal time-series intelligence with formal mathematical formulation, synthetic evaluation benchmark (`runClientAiBenchmark()`), interactive causal lead-lag discovery, and zero-dependency single-command multi-stage Docker build. |

---

## Repository Structure

```text
opspulse-ai/
├── ahmedovac-opspulse-datasource/     # Custom Grafana Go+React Datasource Plugin (REST JSON/CSV, EMA/Delta ops, WS stream, AI proxy)
├── ahmedovac-opspulseai-panel/        # Primary Grafana Panel Plugin (Command Center + Client-Side AI + OpenRouter Hybrid)
├── ahmedovac-opspulse-live-panel/     # Additional Panel #2 (Live RFC 6455 WebSocket Topology & Chaos Spike Stream)
├── ahmedovac-opspulse-causal-panel/   # Additional Panel #3 (Client-Side Causal Matrix, Holt Forecast & What-If Studio)
├── services/
│   ├── mock-api/                      # Deterministic REST (JSON/CSV) + RFC 6455 WebSocket Server (/ws/telemetry)
│   └── ai-gateway/                    # Free-only OpenRouter AI Gateway (Node.js 26)
├── infrastructure/
│   └── grafana/
│       ├── Dockerfile                 # Multi-stage Go + Node 24 + Grafana 13.2.4 builder (zero local Go/Node needed)
│       └── provisioning/              # Provisioned OpsPulse & TestData DB datasources + 8-panel dashboard JSON
├── docs/                              # Architecture, AI Methodology, Bonus Guide, Demo script, Validation Report
├── scripts/
│   └── verify-runtime.mjs             # Live end-to-end runtime verification against Docker stack
├── docker-compose.yml                 # Single-command unified stack (:3000 Grafana, :4000 Mock API+WS, :4001 AI Gateway)
└── .env.example                       # Safe environment variable template
```

---

## One-Command Docker Quick Start

`infrastructure/grafana/Dockerfile` compiles the Go datasource backend (`gpx_opspulse_linux_*`) and builds all 4 React/TypeScript plugins inside Docker, so evaluators only need **Docker Desktop**:

1. **Create `.env` (optional for client-side AI and WebSocket telemetry; add `OPENROUTER_API_KEY` for live free-tier LLM synthesis)**:
   ```bash
   cp .env.example .env
   ```
2. **Build and launch the entire stack**:
   ```bash
   docker compose up -d --build
   ```
3. **Access the live services**:
   - **Grafana UI**: [http://localhost:3000](http://localhost:3000) (`admin` / `opspulse-local-admin`)
   - **Provisioned 8-Panel Dashboard**: [http://localhost:3000/d/a538aeff-5a8a-42a5-901c-938d896fdd6f](http://localhost:3000/d/a538aeff-5a8a-42a5-901c-938d896fdd6f)
   - **Mock REST API & WebSocket**: [http://localhost:4000/health](http://localhost:4000/health) (`ws://localhost:4000/ws/telemetry`)
   - **OpenRouter Free-Only AI Gateway**: [http://localhost:4001/health](http://localhost:4001/health)

---

## Running Automated Tests & Local Builds

```bash
# 1. Mock API HTTP + RFC 6455 WebSocket integration tests
cd services/mock-api && npm test && cd ../..

# 2. Free-Only AI Gateway tests
cd services/ai-gateway && npm test && cd ../..

# 3. Datasource Go backend tests (requires Go >= 1.26)
cd ahmedovac-opspulse-datasource && go test -count=1 -v ./pkg/... && cd ..

# 4. TypeScript, ESLint, Jest & Webpack production build for all 4 plugins
for dir in ahmedovac-opspulse-datasource ahmedovac-opspulseai-panel ahmedovac-opspulse-live-panel ahmedovac-opspulse-causal-panel; do
  (cd "$dir" && npm ci && npm run typecheck && npm run lint && npm run test:ci && npm run build)
done

# 5. End-to-end runtime verification against live Docker Compose stack
node scripts/verify-runtime.mjs

# 6. Playwright @grafana/plugin-e2e suites (against running Docker stack on :3000)
cd ahmedovac-opspulse-datasource && OPSPULSE_API_KEY=local-development-placeholder npx playwright test --reporter=list && cd ..
cd ahmedovac-opspulseai-panel && OPSPULSE_API_KEY=local-development-placeholder npx playwright test --reporter=list && cd ..
```

---

## Documentation Index

- [Bonus Claim & Grading Guide](./docs/BONUS_GUIDE.md)
- [Client-Side AI Methodology & Benchmarks](./docs/AI_METHODOLOGY.md)
- [System Architecture & Security Boundaries](./docs/ARCHITECTURE.md)
- [Demo Walkthrough & Video Script](./docs/DEMO.md)
- [Screenshot Checklist](./docs/SCREENSHOT_CHECKLIST.md)
- [Validation Report](./docs/VALIDATION_REPORT.md)
