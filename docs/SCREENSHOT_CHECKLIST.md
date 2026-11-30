# OpsPulse AI — Screenshot Checklist

Capture these screenshots for Moodle submission (`Atahan Timuray & Ahmet Akif Öcal`):

- [ ] **1. Grafana Plugins Registered**: **Administration → Plugins** showing all 4 custom plugins enabled with zero errors (`ahmedovac-opspulse-datasource`, `ahmedovac-opspulseai-panel`, `ahmedovac-opspulse-live-panel`, `ahmedovac-opspulse-causal-panel`).
- [ ] **2. Datasource Config & Save & Test**: **Connections → Data sources → OpsPulse** showing `http://mock-api:4000`, `ws://localhost:4000/ws/telemetry`, `http://ai-gateway:4001`, encrypted API Key, `"Developed by Atahan Timuray & Ahmet Akif Öcal"`, and green **Save & test**.
- [ ] **3. Primary OpsPulse AI Panel (Mandatory Name + KPIs + Chart)**: Dashboard top panel displaying Overview, 5 KPI cards, SVG Chart with AI anomaly markers / hover tooltip / Holt forecast cone, Service Health, Incidents, and `"Developed by Atahan Timuray & Ahmet Akif Öcal"` footer.
- [ ] **4. Live WebSocket Topology & Chaos Spike**: **OpsPulse Live WebSocket Stream & Microservice Topology** showing `LIVE · WS` badge, clickable SVG topology nodes, and an injected chaos spike alert in the live feed.
- [ ] **5. Causal & Forecast Studio + What-If Simulator + TestData DB**: Panel #7 (OpsPulse DS Granger matrix + What-If sliders) and Panel #8 (`TestData DB` random walk proving existing datasource usage).
- [ ] **6. Client-Side AI + OpenRouter Hybrid Output**: **Client-Side ML Details** tab and **Analyze with OpsPulse AI** output.
- [ ] **7. Query Editor Ops**: Panel Edit showing `Query Mode` (`timeseries` / `live_stream` / `incidents`), `Wire Format` (`JSON`/`CSV`), `Aggregation` (`EMA`), and `Severity` filter.
- [ ] **8. Automated Tests & Build Terminal Output**: Terminal showing Mock API, AI Gateway, and all 4 plugin `typecheck`, `lint`, `test:ci`, and `build` passes.
