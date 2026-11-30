# OpsPulse AI

**OpsPulse AI** is an infrastructure monitoring and AI incident intelligence platform built for **Grafana 13.2.4**. It combines a Go backend REST datasource plugin, a custom React 19 / TypeScript visualization panel, a deterministic JSON/CSV telemetry API, and a server-side Node.js 26 OpenRouter AI Gateway.

> **Developer Attribution**: The OpsPulse AI Panel displays `"Developed by Ahmet Akif Öcal"` in the visible footer. This string is centralized in [constants.ts](./ahmedovac-opspulseai-panel/src/constants.ts) (`DEVELOPER_FULL_NAME`).

---

## Repository Structure

```text
opspulse-ai/
├── ahmedovac-opspulse-datasource/   # Grafana backend datasource plugin (React + TS + Go)
├── ahmedovac-opspulseai-panel/      # Custom Grafana panel plugin (React 19 + TS)
├── services/
│   ├── mock-api/                    # Deterministic REST telemetry API (JSON & CSV, Node 26)
│   └── ai-gateway/                  # Server-side OpenRouter AI analysis service (Node 26)
├── infrastructure/
│   └── grafana/provisioning/        # Provisioned datasources & OpsPulse AI dashboard JSON
├── docs/
│   ├── ARCHITECTURE.md              # Architecture diagram, data flows, & security boundaries
│   ├── DEMO.md                      # Step-by-step demonstration script
│   └── SCREENSHOT_CHECKLIST.md      # Verification & submission screenshot checklist
├── scripts/
│   └── verify-runtime.mjs           # End-to-end Docker stack runtime verification script
├── docker-compose.yml               # Unified Grafana + Mock API + AI Gateway stack
└── .env.example                     # Safe environment variable template
```

---

## Implemented Capabilities

### 1. OpsPulse Data Source (`ahmedovac-opspulse-datasource`)
- **Go Backend (`pkg/`)**: Built against `grafana-plugin-sdk-go`, implementing `QueryDataHandler`, `CheckHealthHandler`, `CallResourceHandler`, and `InstanceDisposer`.
- **REST Connectivity (JSON & CSV)**: Queries system overview, CPU/memory/latency/error-rate/throughput time series, service health tables, incident histories, and custom relative REST paths.
- **Grafana DataFrame Conversion**: Produces typed time-series frames (with `service` and `metric` labels and Grafana units) and tabular DataFrames.
- **Secure Credentials & Reliability**: Stores API keys exclusively in Grafana `secureJsonData`, configures timeouts (`1–120s`), and maps transport, timeout, and HTTP `401/403/404/5xx` errors into actionable messages.
- **AI Proxy Resource Handler**: Routes `/resources/ai/analyze` and `/resources/ai/health` through Grafana's backend to the internal `ai-gateway` container without exposing secrets or internal hosts to the browser.

### 2. OpsPulse AI Panel (`ahmedovac-opspulseai-panel`)
- **Real DataFrame Rendering**: Consumes live Grafana `PanelData.series` frames with zero hardcoded metric values.
- **Visual Sections**: System Health Overview, 5 KPI cards with sparklines and threshold bars, Interactive SVG Performance Chart (`area` / `line` / `bars`) with crosshair hover tooltips and metric isolation, Service Health Indicators, Severity-Filtered Incident Timeline, and AI Incident Intelligence panel.
- **Panel Options**: Primary accent color, CPU/Memory/Error-rate warning thresholds, Chart display mode, per-section visibility toggles, and optional AI Gateway override URL.
- **States & Accessibility**: Handles loading, empty data, partial/full query errors, keyboard navigation, and ARIA labels.

### 3. Deterministic Mock REST API (`services/mock-api`)
- Provides repeatable JSON and CSV endpoints (`/api/v1/metrics/timeseries`, `/api/v1/metrics/cpu`, `/api/v1/metrics/memory`, `/api/v1/metrics/latency`, `/api/v1/metrics/error-rate`, `/api/v1/metrics/throughput`, `/api/v1/metrics/overview`, `/api/v1/services`, `/api/v1/incidents`, plus `.csv` variants).
- Enforces `OPSPULSE_API_KEY` via `X-API-Key` or `Authorization: Bearer` headers.

### 4. Free-Only OpenRouter AI Gateway (`services/ai-gateway`)
- Exposes `GET /health` and `POST /api/analyze` on Node.js 26 (`src/modelPolicy.js`, `src/openrouter.js`, `src/validation.js`, `src/server.js`).
- **Strict Free-Only Billing Protection**:
  - Defaults `OPENROUTER_MODEL` to OpenRouter's free-model router (`openrouter/free`).
  - Only `openrouter/free` or explicit `<provider>/<model>:free` IDs are accepted; any paid model ID (such as `openai/gpt-4o-mini` or `openrouter/auto`) is rejected upfront with `HTTP 403 paid_model_rejected` before making any upstream request.
  - Client `model` overrides and `models` fallback arrays are rejected (`HTTP 400 validation_error`), guaranteeing zero automatic or silent fallback to paid models.
- **Rate-Limit Protection & No Unnecessary Retries**:
  - OpenRouter free models enforce free-tier limits (20 requests/min and 50 requests/day on `$0` lifetime credits, or 1,000 requests/day with `>= $10` lifetime credit purchases).
  - The gateway performs **zero automatic retries** on upstream `HTTP 429`, `402`, or `5xx` responses, preserves `Retry-After` guidance when present, and returns clear diagnostics (`429 upstream_rate_limited`, `503 upstream_unavailable`, `402 upstream_payment_required`).
- **Security & Explicit Local Fallback**:
  - Reads `OPENROUTER_API_KEY` exclusively from server-side environment variables, validates `Content-Type` (`415`), enforces payload caps (`413`), requires non-empty telemetry (`400`), enforces timeouts (`504`), and redacts credentials from error text.
  - Instructs OpenRouter to return structured JSON separating **measured observations** from **unconfirmed root-cause hypotheses** and explicit **data limitations**.
  - When `OPENROUTER_API_KEY` is unconfigured (`503 ai_not_configured`) or free models hit rate limits (`429`), users can explicitly invoke the **Local Statistical Fallback (Non-LLM Demo Mode)** (`demoFallback: true` or `ALLOW_LOCAL_FALLBACK=true`), which sets `meta.isRealLlm: false` and displays a clear non-LLM warning banner in the UI.

### Bonus & Advanced Capabilities
- **Backend Resource Proxy (`CallResource`)**: The Go datasource proxies AI analysis through Grafana (`/api/datasources/uid/opspulse-ds/resources/ai/analyze`), keeping Docker service discovery and credentials isolated from the browser.
- **Explicit Non-LLM Demo Fallback**: Offline or rate-limited evaluators can inspect the full DataFrame-to-AI-panel workflow cleanly while preserving strict honesty (`LOCAL FALLBACK (Non-LLM)` badge + disclaimer banner).
- **Dashboard `$service` Templating & Custom Endpoints**: Interactive service dropdown filtering across every panel plus arbitrary custom relative JSON/CSV endpoint queries.
- **Interactive SVG Telemetry Chart**: Supports `Area`, `Line`, and `Bars` modes, metric chip isolation (double-click), warning threshold line, crosshair, and live tooltips.
- **Dual Playwright E2E Test Suites**: Automated `@grafana/plugin-e2e` suites for both datasource config/query execution and panel rendering/options/fallback UX.

---

## Prerequisites

- **Docker Desktop** (Compose v2)
- **Node.js 26.13.1** & **npm 11** (for local plugin builds/tests)
- **Go 1.27** & **Mage 1.17** (for compiling the Go datasource binary)

---

## Installation & Quick Start

1. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set `OPENROUTER_API_KEY` from your OpenRouter account (create an API key without needing to select a paid model; `.env.example` defaults `OPENROUTER_MODEL=openrouter/free`, and only `openrouter/free` or `:free` slugs are accepted). Leave `OPENROUTER_API_KEY` unchanged if testing telemetry or offline fallback only—AI requests will cleanly report `503 ai_not_configured`. After updating `.env`, recreate the gateway container with `docker compose up -d ai-gateway` (do not delete Docker volumes).

2. **Build plugins (if modifying plugin source)**:
   ```bash
   # Datasource frontend + Linux ARM64 Go backend
   cd ahmedovac-opspulse-datasource
   npm ci
   npm run build
   mage -v build:linuxARM64

   # Panel frontend
   cd ../ahmedovac-opspulseai-panel
   npm ci
   npm run build
   cd ..
   ```

3. **Start the unified Docker Compose stack**:
   ```bash
   docker compose up -d --build
   ```

4. **Access the services**:
   - **Grafana**: [http://localhost:3000](http://localhost:3000) (`admin` / `opspulse-local-admin`)
   - **Mock REST API**: [http://localhost:4000/health](http://localhost:4000/health)
   - **AI Gateway**: [http://localhost:4001/health](http://localhost:4001/health)

---

## Verifying Free-Only OpenRouter AI Inference vs. Local Fallback

1. **Confirm Free-Only Gateway Configuration**:
   Query `GET http://localhost:4001/health` and verify:
   - `"model": "openrouter/free"` (or an explicit `*:free` model ID)
   - `"modelAllowed": true`, `"freeOnlyEnforced": true`, `"paidFallbacksAllowed": false`
   - `"mode": "openrouter"` when `OPENROUTER_API_KEY` is configured in `.env` (`"unconfigured"` otherwise; `"blocked_paid_model"` if overridden with a paid slug).
2. **Verify Real LLM Inference in the Grafana Panel**:
   - Open the provisioned dashboard and click **Analyze with OpsPulse AI**.
   - Real OpenRouter responses display the blue **`OPENROUTER FREE LLM · openrouter · <resolved-free-model> (<latency>ms)`** badge (`meta.isRealLlm: true`, `meta.freeOnly: true`, `meta.fallbackUsed: false`) and token usage returned by OpenRouter, synthesizing measured metrics and hypotheses using the selected free model.
3. **Verify Local Statistical Fallback (Non-LLM)**:
   - Clicking **Run Local Fallback Demo (Non-LLM)** (or setting `ALLOW_LOCAL_FALLBACK=true` when `OPENROUTER_API_KEY` is unset) runs `buildStatisticalFallback()` locally inside `ai-gateway` without contacting OpenRouter.
   - It displays the amber **`LOCAL FALLBACK (Non-LLM) · local-statistical-fallback · deterministic-rules-v1`** badge (`meta.isRealLlm: false`, `meta.fallbackUsed: true`) plus an explicit **Non-LLM Demonstration Mode** warning banner stating that output comes from deterministic threshold rules rather than generative LLM inference.
4. **Rate-Limit Behavior (`HTTP 429`)**:
   - OpenRouter free models are limited to 20 RPM and 50 RPD (or 1,000 RPD with `>= $10` lifetime credit purchases). If OpenRouter returns `HTTP 429`, `ai-gateway` makes zero automatic retries and surfaces the rate-limit message in the UI error banner with a manual option to view the non-LLM fallback demo.

---

## Running Tests & Verification

```bash
# 1. Mock API unit & HTTP tests
cd services/mock-api && npm test && cd ../..

# 2. AI Gateway unit & mock OpenRouter tests
cd services/ai-gateway && npm test && cd ../..

# 3. Datasource Go backend tests
cd ahmedovac-opspulse-datasource && go test -v ./pkg/... && cd ..

# 4. Datasource frontend TypeScript, lint, Jest, & production build
cd ahmedovac-opspulse-datasource && npm run typecheck && npm run lint && npm run test:ci && npm run build && cd ..

# 5. Panel frontend TypeScript, lint, Jest, & production build
cd ahmedovac-opspulseai-panel && npm run typecheck && npm run lint && npm run test:ci && npm run build && cd ..

# 6. End-to-end runtime API verification against live Docker stack
node scripts/verify-runtime.mjs

# 7. Grafana @grafana/plugin-e2e Playwright suites (requires Docker stack running on :3000)
cd ahmedovac-opspulse-datasource && OPSPULSE_API_KEY=local-development-placeholder npx playwright test --reporter=list && cd ..
cd ahmedovac-opspulseai-panel && OPSPULSE_API_KEY=local-development-placeholder npx playwright test --reporter=list && cd ..
```

---

## Documentation

- [Architecture Documentation](./docs/ARCHITECTURE.md)
- [Demo Walkthrough](./docs/DEMO.md)
- [Screenshot Checklist](./docs/SCREENSHOT_CHECKLIST.md)
- [Validation Report](./docs/VALIDATION_REPORT.md)
