# OpsPulse AI — System Architecture

## Overview

OpsPulse AI is an end-to-end infrastructure monitoring and AI incident intelligence platform built inside **Grafana 13.2.4**. It connects a deterministic telemetry REST API, a Grafana backend datasource plugin in Go, a custom React/TypeScript panel plugin, and a server-side Node.js 26 AI Gateway backed by OpenRouter.

```mermaid
flowchart LR
  subgraph Browser["Browser (Grafana UI :3000)"]
    Panel["OpsPulse AI Panel\n(React 19 + TypeScript)"]
  end

  subgraph DockerNet["Docker Compose Network"]
    Grafana["Grafana 13.2.4 Server\n(opspulse-grafana)"]
    DS["OpsPulse Datasource\nGo Backend (gpx_opspulse)"]
    MockAPI["Mock REST API (:4000)\nNode.js 26 (JSON + CSV)"]
    AIGW["AI Gateway (:4001)\nNode.js 26"]
  end

  OpenRouter["OpenRouter API\n(https://openrouter.ai/api/v1)"]

  Panel -->|"Grafana /api/ds/query"| Grafana
  Panel -->|"POST /api/datasources/uid/opspulse-ds/resources/ai/analyze"| Grafana
  Grafana -->|"gRPC Plugin SDK"| DS
  DS -->|"HTTP GET + X-API-Key / Bearer"| MockAPI
  DS -->|"CallResource POST /api/analyze"| AIGW
  AIGW -->|"HTTPS POST + OPENROUTER_API_KEY"| OpenRouter
```

## Component Responsibilities

### 1. Deterministic Mock REST API (`services/mock-api`)
- **Runtime**: Node.js 26 (`node:26-alpine`), zero external dependencies.
- **Port & Service Name**: `4000`, reachable inside Docker at `http://mock-api:4000`.
- **Authentication**: Enforces `OPSPULSE_API_KEY` on all `/api/v1/*` routes via `X-API-Key` or `Authorization: Bearer`. `GET /health` remains unauthenticated for container health probes.
- **Deterministic Engine**: Telemetry values and incidents are pure mathematical functions of `(from, to, intervalMs, service, metric)` over repeatable 45-minute cycles, producing identical outputs for repeated queries while guaranteeing correlated load/latency/error anomalies in live `now-6h` windows.
- **Wire Formats**: Every resource supports both **JSON** and **CSV** (`?format=csv`, `.csv` suffix, or `Accept: text/csv`).

### 2. OpsPulse Datasource Plugin (`ahmedovac-opspulse-datasource`)
- **Plugin ID**: `ahmedovac-opspulse-datasource` (`type: datasource`, `backend: true`).
- **Go Backend (`pkg/`)**:
  - `pkg/models/settings.go`: Loads `jsonData` (`baseUrl`, `aiGatewayUrl`, `timeoutSeconds`, `defaultFormat`) and encrypted `secureJsonData.apiKey`.
  - `pkg/plugin/client.go`: Contextual HTTP client with configurable timeout (`1s–120s`), response byte limit, and human-readable error mapping (`401/403`, `404`, `5xx`, timeouts, DNS/connection errors).
  - `pkg/plugin/parser.go`: Converts JSON envelopes and RFC 4180 CSV tables into strongly typed Grafana `data.Frame`s with labels (`service`, `metric`) and Grafana units (`percent`, `ms`, `reqps`).
  - `pkg/plugin/datasource.go`: Implements `QueryDataHandler`, `CheckHealthHandler`, `CallResourceHandler` (`ai/analyze`, `ai/health`), and `InstanceDisposer`.
- **Frontend (`src/`)**: `ConfigEditor` (secret-safe `SecretInput`), `QueryEditor` (query mode, metric, service, JSON/CSV wire format, time-series/table frame mode, custom path), and template variable interpolation (`applyTemplateVariables`).

### 3. OpsPulse AI Panel Plugin (`ahmedovac-opspulseai-panel`)
- **Plugin ID**: `ahmedovac-opspulseai-panel` (`type: panel`).
- **Data Extraction (`src/utils/dataframe.ts`)**: Parses Grafana `PanelData.series` directly—supporting time-series wide/multi frames, long table frames (`timeseries_table`), services frames, incidents frames, and overview frames—with zero hardcoded metric values.
- **Visual Modules (`src/components/`)**:
  - `OverviewHeader`: Overall system health status, calculated/measured health score, service availability, active incident count.
  - `KpiGrid`: 5 KPI cards (CPU, Memory, API Latency p95, Error Rate, Request Throughput) with sparklines, threshold progress bars, deltas vs. window average, and hover statistics.
  - `PerformanceChart`: Responsive SVG chart (`area`, `line`, `bars` modes), interactive series isolation/toggles, warning threshold line, crosshair, and live value tooltip.
  - `ServiceHealthGrid`: Expandable per-service SLA and resource cards.
  - `IncidentTimeline`: Severity-filtered interactive timeline with expandable summaries and peak values.
  - `AiAnalysisPanel`: Sends measured DataFrame summary to the backend proxy (`aiClient.ts`) and renders structured AI output separating **Measured Observations** from **Unconfirmed Root-Cause Hypotheses**.
- **Developer Attribution**: Centralized in `src/constants.ts` (`DEVELOPER_FULL_NAME` / `DEVELOPER_ATTRIBUTION`).

### 4. Free-Only OpenRouter AI Gateway (`services/ai-gateway`)
- **Runtime**: Node.js 26 (`node:26-alpine`), zero external dependencies.
- **Port & Service Name**: `4001`, reachable inside Docker at `http://ai-gateway:4001`.
- **Free-Only Model Policy (`src/modelPolicy.js`)**: Defaults `OPENROUTER_MODEL` to `openrouter/free` and accepts only `openrouter/free` or explicit `<provider>/<model>:free` identifiers. Any paid model slug is rejected with `HTTP 403 paid_model_rejected` before inspecting or sending upstream requests; client `model` / `models` payload overrides are blocked with `400 validation_error`, preventing paid fallbacks.
- **Health & Mode Reporting**: `GET /health` reports `mode` (`openrouter`, `local_fallback`, `unconfigured`, or `blocked_paid_model`), `openrouterConfigured`, `localFallbackEnabled`, `model`, `modelAllowed`, `freeOnlyEnforced: true`, and `paidFallbacksAllowed: false` without revealing API secrets.
- **Rate-Limit & Security Controls**:
  - Reads `OPENROUTER_API_KEY` solely from server environment variables; redacts secret tokens from error diagnostics and never exposes keys in `/health`, error payloads, logs, or browser responses.
  - Enforces `Content-Type: application/json` (`415`), streaming body size limit `MAX_BODY_BYTES` (`413`), strict payload validation requiring non-empty telemetry (`400`), and OpenRouter timeout via `AbortSignal.timeout` (`504`).
  - Zero automatic retries on upstream `HTTP 429` (`upstream_rate_limited`), `402` (`upstream_payment_required`), or `5xx` (`upstream_unavailable`) responses so free-tier quotas (20 RPM / 50 RPD or 1,000 RPD with `$10+` lifetime purchases) are respected cleanly.
  - Truthfulness prompt constraints instruct OpenRouter to distinguish measured telemetry values from unconfirmed hypotheses and declare data limitations.
  - Missing/placeholder keys fail fast with HTTP `503 ai_not_configured` (`fallbackAvailable: true`). When `ALLOW_LOCAL_FALLBACK=true` (while unconfigured) or the UI explicitly requests `demoFallback: true`, `buildStatisticalFallback()` returns deterministic threshold-based analysis marked with `meta.isRealLlm: false`, `meta.fallbackUsed: true`, and an unmistakable non-LLM disclaimer notice.

## Bonus Architectural Extensions

- **Go `CallResource` AI Proxy**: Routes browser AI requests through Grafana's authenticated backend (`/resources/ai/analyze`, `/resources/ai/health`) to Docker internal `http://ai-gateway:4001`.
- **Custom REST Path Query Mode**: Query arbitrary JSON or `.csv` endpoints relative to `baseUrl` alongside built-in `timeseries`, `services`, `incidents`, and `overview` modes.
- **Dual Playwright E2E Coverage**: Both `ahmedovac-opspulse-datasource` and `ahmedovac-opspulseai-panel` extend `@grafana/plugin-e2e` against `infrastructure/grafana/provisioning` and live Docker containers.

## Security & Secret Boundaries

| Secret | Storage Location | Sent To | Never Sent To |
| --- | --- | --- | --- |
| `OPSPULSE_API_KEY` | Docker env + Grafana `secureJsonData` | Mock API (`X-API-Key` from Go backend) | Browser / Panel JS |
| `OPENROUTER_API_KEY` | Docker env (`ai-gateway` container only) | OpenRouter HTTPS API | Grafana, Browser, Logs, `/health` |
