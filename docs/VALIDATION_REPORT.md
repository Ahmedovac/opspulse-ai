# OpsPulse AI — Final Validation Report

**Group Members**: Atahan Timuray & Ahmet Akif Öcal (MIS 233.01, Fall 2026)

---

## 1. Completed Upgrades & Bonus Implementation

- **Mandatory Requirement (90%)**: Group attribution `"Developed by Atahan Timuray & Ahmet Akif Öcal"` centralized in `src/constants.ts` and `src/plugin.json` across all 4 plugins, visibly rendered in every panel and datasource editor footer.
- **WebSocket Live Streaming (+5 Bonus)**: Pure Node.js RFC 6455 WebSocket server (`services/mock-api/src/wsServer.js` at `/ws/telemetry`) + RxJS `Observable` streaming in `ahmedovac-opspulse-datasource` (`queryMode: 'live_stream'`) + standalone `ahmedovac-opspulse-live-panel` with live topology SVG graph and interactive **Inject Live Chaos Spike** trigger.
- **Datasource Ops (+5 Bonus) & Datasource Add (+5 Bonus)**: Added server-side `moving_avg`, `ema`, `delta` aggregations, `window` length, incident `severity` filtering, and `GET /api/v1/topology` across Mock API, Go backend (`pkg/plugin/datasource.go`), and React `QueryEditor.tsx`.
- **Datasource Usage (+1 Bonus)**: Provisioned `TestData DB` (`uid: trlxrdZVk`) bound directly to Panel #8 (`ahmedovac-opspulse-causal-panel`) on the default dashboard.
- **Client-Side Research-Grade AI (+10 AI & VBB Bonus)**: Implemented 4-stage `Causal-Pulse v1` in-browser AI (`clientAiEngine.ts` & `causalEngine.ts`): MAD+EWMA+IQR ensemble anomaly detection, CUSUM changepoint backtracking, Lag-Aware Granger causal matrix, and grid-optimized Holt linear smoothing with 95% confidence cones, SLA breach ETA, CSV/JSON export, and What-If load sliders.
- **Additional Panels (+2 Bonus)**: Added two standalone custom panel plugins (`ahmedovac-opspulse-live-panel` and `ahmedovac-opspulse-causal-panel`) for a total of 3 custom panels + 1 custom datasource.
- **Multi-Stage Docker Build**: Added `infrastructure/grafana/Dockerfile` compiling the Go backend and all 4 React/TS plugins inside Docker so `docker compose up -d --build` runs cleanly out of the box.

---

## 2. Automated Tests, Build & Live Docker/Grafana Verification

Executed on macOS `arm64` (`Docker 29.10.1`, `Docker Compose v5.8.1`, `Go 1.27.4`, `Node v24.21.0`, `npm 11.19.0`):

| Component / Check | Command | Observed Result | Scope Verified |
| --- | --- | --- | --- |
| **Mock API (HTTP + RFC 6455 WebSocket)** | `cd services/mock-api && npm test` | **5 passed, 0 failed** (77.2 ms) | Determinism, API key auth, JSON/CSV, `ema`/`delta` aggregation, `severity` filter, `/api/v1/topology`, and live RFC 6455 WS `subscribe`/`inject_spike`/`ping`/auth. |
| **AI Gateway (Free-Only OpenRouter)** | `cd services/ai-gateway && npm test` | **16 passed, 0 failed** (424.1 ms) | `/health`, `openrouter/free` enforcement, `403 paid_model_rejected`, `429`/`503`/`504`, secret redaction, manual local fallback. |
| **Datasource Go Backend** | `cd ahmedovac-opspulse-datasource && go test -count=1 -v ./pkg/...` | **3 passed, 0 failed** (1.833 s) | `TestCheckHealthValidationAndHTTP`, `TestQueryDataJSONAndCSV` (including `ema` window + `severity` filtering), `TestQueryDataTimeoutAndCallResourceProxy`. |
| **Datasource Plugin (`ahmedovac-opspulse-datasource`)** | `npm run typecheck && npm run lint && npm run test:ci && npm run build` | **5 passed, 0 failed** · `tsc` 0 errors · `eslint` 0 errors / 0 warnings · Webpack compiled (287 ms) | Template variables, `filterQuery`, RxJS WebSocket `live_stream` Observable, `ConfigEditor`, and `QueryEditor`. |
| **Main Panel (`ahmedovac-opspulseai-panel`)** | `npm run typecheck && npm run lint && npm run test:ci && npm run build` | **14 passed, 0 failed** (3 suites) · `tsc` 0 errors · `eslint` 0 errors / 0 warnings · Webpack compiled (423 ms) | `dataframe.test.ts`, `clientAiEngine.test.ts` (MAD+EWMA, CUSUM, Granger lag recovery, Holt forecast, benchmark), and `SimplePanel.test.tsx`. |
| **Live Topology Panel (`ahmedovac-opspulse-live-panel`)** | `npm run typecheck && npm run lint && npm run test:ci && npm run build` | **1 passed, 0 failed** · `tsc` 0 errors · `eslint` 0 errors / 0 warnings · Webpack compiled (68 ms) | WebSocket live tick rendering, topology node click inspection, `inject_spike`, pause/resume, and group attribution. |
| **Causal Studio Panel (`ahmedovac-opspulse-causal-panel`)** | `npm run typecheck && npm run lint && npm run test:ci && npm run build` | **3 passed, 0 failed** · `tsc` 0 errors · `eslint` 0 errors / 0 warnings · Webpack compiled (67 ms) | Granger causal matrix, What-If slider breach escalation, generic `TestData DB` compatibility, empty/loading states, and group attribution. |
| **Client-Side AI Benchmark** | `runClientAiBenchmark()` | **Passed** | `ensemble` (P=1.0, R=0.667, F1=0.80), `causalDirectionRecovered=true` (`lag=1`), `changepointErrorSteps=0`, `holtRmse=8.66`. |
| **Live Docker Compose Stack (`Grafana 13.2.4`)** | `docker compose up -d --build && docker compose ps` | **All 3 containers Up** (`opspulse-mock-api` healthy on `:4000`, `opspulse-ai-gateway` healthy on `:4001`, `opspulse-grafana` running on `:3000`) | Multi-stage Go + Node build inside Docker; unsigned custom plugins loaded via `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS`. |
| **End-to-End Runtime Verification** | `node scripts/verify-runtime.mjs` | **ALL RUNTIME CHECKS PASSED** | Mock API + live WebSocket ticks & spike injection, AI Gateway `/health`, Grafana `/api/plugins/errors` = `[]`, all 4 plugins registered & enabled, OpsPulse DS + TestData DB health OK, `/api/ds/query` (JSON, CSV, `ema`, `severity=critical`, TestData DB), Go `CallResource` AI proxy, and provisioned 8-panel dashboard verified. |

---

## 3. Running & Testing Locally

```bash
# 1. Start the full Docker Compose stack (Grafana 13.2.4 + Mock API/WS + AI Gateway)
cp -n .env.example .env
docker compose up -d --build
docker compose ps

# 2. Verify live Grafana plugin registration, queries, WebSocket & AI proxy
node scripts/verify-runtime.mjs

# 3. Run Playwright @grafana/plugin-e2e suites against Grafana on :3000
cd ahmedovac-opspulse-datasource && OPSPULSE_API_KEY=local-development-placeholder npx playwright test --reporter=list && cd ..
cd ahmedovac-opspulseai-panel && OPSPULSE_API_KEY=local-development-placeholder npx playwright test --reporter=list && cd ..
```

- **Grafana UI**: `http://localhost:3000` (`admin` / `opspulse-local-admin`)
- **Provisioned 8-Panel Dashboard**: `http://localhost:3000/d/a538aeff-5a8a-42a5-901c-938d896fdd6f`
- **Mock API & WebSocket Health**: `http://localhost:4000/health` (`ws://localhost:4000/ws/telemetry`)
- **AI Gateway Health**: `http://localhost:4001/health`
