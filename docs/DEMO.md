# OpsPulse AI — Demo Walkthrough

## 1. Start the Platform

1. Create a `.env` file from `.env.example` (optional for basic telemetry; required with a valid `OPENROUTER_API_KEY` for live LLM analysis):
   ```bash
   cp .env.example .env
   ```
2. Build and start all services:
   ```bash
   docker compose up -d --build
   ```
3. Verify all three services are healthy:
   ```bash
   docker compose ps
   curl -s http://localhost:4000/health
   curl -s http://localhost:4001/health
   curl -s -u admin:opspulse-local-admin http://localhost:3000/api/plugins/errors
   ```

## 2. Verify Datasource Configuration & Health

1. Open Grafana at `http://localhost:3000` (`admin` / `opspulse-local-admin`).
2. Navigate to **Connections → Data sources → OpsPulse**.
3. Observe:
   - **API Base URL**: `http://mock-api:4000`
   - **API Key**: Configured securely (`secureJsonFields.apiKey = true`)
   - **AI Gateway URL**: `http://ai-gateway:4001`
4. Click **Save & test** and confirm the green banner reports `OpsPulse API connected at http://mock-api:4000 (...)`.

## 3. Explore the OpsPulse AI Dashboard

1. Open **Dashboards → OpsPulse AI — Infrastructure & Incident Intelligence** (`uid: a538aeff-5a8a-42a5-901c-938d896fdd6f`).
2. **Overview & KPIs**: Inspect System Health status, Health Score, CPU Usage, Memory Usage, API Latency (p95), Error Rate, Request Throughput, and the visible `"Developed by Ahmet Akif Öcal"` attribution footer derived from live DataFrames.
3. **Interactive Chart**:
   - Hover across the time-series chart to inspect synchronized metric timestamps and values.
   - Double-click a metric chip (e.g., `CPU Usage`) to isolate a single metric and see the warning threshold dashed line (`75%`).
4. **Service Filter (`$service`)**: Switch the top dashboard variable from `all` to `inference-worker` or `api-gateway` and watch every panel update dynamically.
5. **Service Health & Incidents**: Expand a service row to view throughput/uptime, filter incidents by severity (`critical`, `high`, `medium`), and expand an incident for summary & peak values.
6. **CSV vs JSON Interoperability**: Look at **API Latency & Error Rate (CSV Feed)** and **Incident History Table (CSV Feed)** — both execute queries against the `.csv` / `?format=csv` REST path and convert CSV into Grafana DataFrames.

## 4. Trigger AI Incident Intelligence

1. In the **AI Incident Intelligence (OpenRouter)** section at the bottom of the OpsPulse AI Control Center panel, click **Analyze with OpsPulse AI**.
2. Observe:
   - The request flows browser → Grafana Go backend resource proxy (`/api/datasources/uid/opspulse-ds/resources/ai/analyze`) → `ai-gateway:4001/api/analyze` → OpenRouter using the free-only router (`OPENROUTER_MODEL=openrouter/free`).
   - If `OPENROUTER_API_KEY` is configured, structured cards appear tagged `OPENROUTER FREE LLM` showing **Incident Summary**, **Measured Observations**, **Detected Anomalies**, **Possible Root Causes (Hypotheses)** with verification steps, **Recommended Actions**, **Risk Assessment**, and **Analysis Limitations**.
   - If `OPENROUTER_API_KEY` is not yet set (or free-tier `HTTP 429` rate limits are hit), the UI displays an explicit diagnostic notice plus a **Run Local Fallback Demo (Non-LLM)** button to demonstrate the full DataFrame-to-panel analysis flow offline with explicit `LOCAL FALLBACK (Non-LLM)` badges and warning banners.

## 5. Inspect Panel Options

1. Click the panel menu (`⋮`) → **Edit**.
2. In the right-hand panel options sidebar:
   - Adjust **Primary accent color**
   - Lower **CPU warning threshold (%)** to see KPI warning state update live
   - Switch **Chart display mode** between `Area`, `Line`, and `Bars`
   - Toggle individual section switches (`Show System Health overview`, `Show KPI cards`, etc.)
