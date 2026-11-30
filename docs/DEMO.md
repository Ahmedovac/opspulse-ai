# OpsPulse AI — Demo Walkthrough & Video Script (1–2 Minutes)

**Students**: Atahan Timuray & Ahmet Akif Öcal (MIS 233.01, Boğaziçi University)

---

## 1. Quick Start

```bash
cp .env.example .env
docker compose up -d --build
node scripts/verify-runtime.mjs
```

Open Grafana at `http://localhost:3000` (`admin` / `opspulse-local-admin`) → **Dashboards → OpsPulse AI — Infrastructure & Incident Intelligence** (`uid: a538aeff-5a8a-42a5-901c-938d896fdd6f`).

---

## 2. 90-Second YouTube Demo Script (Covers Every Bonus)

1. **[0:00 – 0:15] Mandatory Baseline & Plugins**:
   - Show the Grafana Dashboard and point to `"Developed by Atahan Timuray & Ahmet Akif Öcal"` in the panel footer.
   - Briefly show **Administration → Plugins** confirming all 4 custom plugins are loaded with zero errors (`ahmedovac-opspulse-datasource`, `ahmedovac-opspulseai-panel`, `ahmedovac-opspulse-live-panel`, `ahmedovac-opspulse-causal-panel`).
2. **[0:15 – 0:35] Custom Datasource Ops (JSON, CSV, EMA, Severity, Templating)**:
   - Switch the `$service` dropdown at the top of the dashboard (`all` → `inference-worker`).
   - Show the **Query Editor** on a panel demonstrating `Query Mode`, `Wire Format` (`JSON` vs. `CSV`), `Aggregation` (`EMA`), and `Severity` filtering.
3. **[0:35 – 0:55] Live WebSocket Topology & Chaos Spike Injection (+5 Bonus)**:
   - Scroll to **OpsPulse Live WebSocket Stream & Microservice Topology** (`LIVE · WS` badge incrementing ticks every second).
   - Click a node in the SVG topology graph (`api-gateway`), then click **Inject Live Chaos Spike** to watch `inference-worker` turn critical/red in real time with live feed alerts.
4. **[0:55 – 1:20] Client-Side Causal-Pulse AI + What-If Studio (+10 AI & VBB Bonus)**:
   - On the main panel, double-click a metric chip (`CPU Usage`) to view the **AI Anomaly Markers**, **Warning Threshold**, and **Holt Forecast 95% Cone**, and click **Client-Side ML Details** to show MAD+EWMA anomalies and Granger Lead-Lag Causal links running 100% in browser JS.
   - In **OpsPulse AI Causal & Forecast Studio**, drag the **What-If Load Multiplier** slider (`1.0x` → `1.6x`) to watch Time-to-SLA-Breach ETA update instantaneously, and point out Panel #8 bound to built-in `TestData DB` (`+1 Datasource usage`).
5. **[1:20 – 1:35] OpenRouter Hybrid Synthesis & Automated Tests**:
   - Click **Analyze with OpsPulse AI** (OpenRouter Free LLM or explicit Non-LLM Local Fallback demo).
   - Finish on terminal showing unit/build checks passing across all services and plugins.
