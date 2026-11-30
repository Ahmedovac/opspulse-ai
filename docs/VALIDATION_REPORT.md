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
- **Multi-Stage Docker Build**: Added `infrastructure/grafana/Dockerfile` compiling the Go backend and all 4 React/TS plugins inside Docker so `docker compose up -d --build` runs with zero local Go/Node/Mage prerequisites.

---

## 2. Checks Executed & Observed Results in This Session

All checks below were executed after the final code edits (environment: macOS `arm64`, Node `v24.21.0`, npm `11.19.0`):

| Component / Check | Command | Observed Result | Notes |
| --- | --- | --- | --- |
| **Mock API (HTTP + RFC 6455 WebSocket)** | `cd services/mock-api && npm test` | **5 passed, 0 failed** (77.2 ms) | Determinism, auth, JSON/CSV, `ema`/`delta` aggregation, `severity` filter, `/api/v1/topology`, and live RFC 6455 WS `subscribe`/`inject_spike`/`ping`/auth. *(Run with sandbox bypass for `127.0.0.1` loopback)* |
| **AI Gateway (Free-Only OpenRouter)** | `cd services/ai-gateway && npm test` | **16 passed, 0 failed** (424.1 ms) | `/health`, `openrouter/free` enforcement, `403 paid_model_rejected`, `429`/`503`/`504`, secret redaction, manual local fallback. *(Run with sandbox bypass for `127.0.0.1` loopback)* |
| **Datasource Plugin (`ahmedovac-opspulse-datasource`)** | `npm run typecheck && npm run lint && npm run test:ci && npm run build` | **5 passed, 0 failed** · `tsc` 0 errors · `eslint` 0 errors / 0 warnings · Webpack compiled (229 ms) | Covers template variables, `filterQuery`, RxJS WebSocket `live_stream` Observable, `ConfigEditor`, and `QueryEditor`. |
| **Main Panel (`ahmedovac-opspulseai-panel`)** | `npm run typecheck && npm run lint && npm run test:ci && npm run build` | **14 passed, 0 failed** (3 suites) · `tsc` 0 errors · `eslint` 0 errors / 0 warnings · Webpack compiled (455 ms) | Covers `dataframe.test.ts`, `clientAiEngine.test.ts` (MAD+EWMA, CUSUM, Granger lag recovery, Holt forecast, benchmark), and `SimplePanel.test.tsx`. |
| **Live Topology Panel (`ahmedovac-opspulse-live-panel`)** | `npm run typecheck && npm run lint && npm run test:ci && npm run build` | **1 passed, 0 failed** · `tsc` 0 errors · `eslint` 0 errors / 0 warnings · Webpack compiled (81 ms) | Verifies WebSocket live tick rendering, topology node click inspection, `inject_spike`, pause/resume, and group attribution. |
| **Causal Studio Panel (`ahmedovac-opspulse-causal-panel`)** | `npm run typecheck && npm run lint && npm run test:ci && npm run build` | **3 passed, 0 failed** · `tsc` 0 errors · `eslint` 0 errors / 0 warnings · Webpack compiled (65 ms) | Verifies Granger causal matrix, What-If slider breach escalation, generic `TestData DB` compatibility, empty/loading states, and group attribution. |
| **Built `dist/` & Provisioned Dashboard Verification** | `node` inspection script | **Passed** | Confirmed `dist/plugin.json` and `dist/module.js` exist in all 4 plugins with `"Developed by Atahan Timuray & Ahmet Akif Öcal"`, zero secrets, and valid 8-panel `dashboard.json`. |
| **Client-Side AI Benchmark** | `ts-node` running `runClientAiBenchmark()` | **Passed** | `ensemble` (P=1.0, R=0.667, F1=0.80), `causalDirectionRecovered=true` (`lag=1`), `changepointErrorSteps=0`, `holtRmse=8.66`. |

---

## 3. Not Executed Locally (Docker Desktop / Go Toolchain Not Installed on This Host)

Because `docker` and `go` binaries are not installed on the current host machine, the following container/Go runtime steps were **not** executed in this session and should be run on a machine with Docker Desktop:

```bash
# 1. Build & start the full Grafana + Mock API + AI Gateway stack (compiles Go + all 4 plugins inside Docker)
cp .env.example .env
docker compose up -d --build

# 2. Run live end-to-end verification against Docker stack
node scripts/verify-runtime.mjs

# 3. Run Go backend unit tests (either locally with Go >=1.26 or inside golang:1.26-alpine)
cd ahmedovac-opspulse-datasource && go test -count=1 -v ./pkg/... && cd ..

# 4. Run Playwright @grafana/plugin-e2e suites against live Grafana on :3000
cd ahmedovac-opspulse-datasource && OPSPULSE_API_KEY=local-development-placeholder npx playwright test --reporter=list && cd ..
cd ahmedovac-opspulseai-panel && OPSPULSE_API_KEY=local-development-placeholder npx playwright test --reporter=list && cd ..
```
