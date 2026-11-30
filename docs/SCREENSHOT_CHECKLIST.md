# OpsPulse AI — Screenshot Checklist

Use this checklist to capture complete evidence of system functionality:

- [ ] **1. Docker Stack Health**: Terminal output of `docker compose ps` showing `opspulse-mock-api` (healthy), `opspulse-ai-gateway` (healthy), and `opspulse-grafana` (running).
- [ ] **2. Grafana Plugins Registered**: Grafana **Administration → Plugins** showing `Opspulse` (`ahmedovac-opspulse-datasource`) and `Opspulse-Ai` (`ahmedovac-opspulseai-panel`) enabled with zero errors.
- [ ] **3. Datasource Config & Health Check**: **Connections → Data sources → OpsPulse** showing `http://mock-api:4000`, `http://ai-gateway:4001`, encrypted API Key state (`Configured`), and green **Save & test** confirmation.
- [ ] **4. Full OpsPulse AI Dashboard**: Overview of **OpsPulse AI — Infrastructure & Incident Intelligence** displaying Overview Banner, 5 KPIs, Time-Series Chart, Service Health Indicators, Incident Timeline, AI section, and `"Developed by Ahmet Akif Öcal"` footer.
- [ ] **5. Chart Hover Tooltip & Threshold Line**: Interactive chart hovered over a spike with visible tooltip and warning threshold line on an isolated metric.
- [ ] **6. Service Filter & Expanded Incident**: Dashboard filtered to a specific service (e.g., `inference-worker`) with an expanded service row and expanded incident card.
- [ ] **7. JSON & CSV Query Editor**: Grafana Panel Edit / Explore view showing the custom `QueryEditor` (`Query Mode`, `Metric`, `Service`, `Wire Format: JSON / CSV`, `Frame Format`) and resulting Table / Time Series data.
- [ ] **8. AI Incident Intelligence Output**: Structured OpenRouter (`OPENROUTER LLM`) or clearly badged Local Fallback (`LOCAL FALLBACK (Non-LLM)`) response rendered in the panel showing **Measured Observations** separated from **Possible Root Causes (Hypotheses)** and **Recommended Actions**.
- [ ] **9. Panel Configuration Options**: Panel edit sidebar showing accent color picker, CPU/Memory/Error-rate threshold inputs, Chart display mode (`Area`/`Line`/`Bars`), and section visibility toggles.
- [ ] **10. Automated & E2E Tests Summary**: Terminal output showing passing Go tests, datasource Jest & Playwright E2E tests, panel Jest & Playwright E2E tests, mock-api tests, and ai-gateway tests.
