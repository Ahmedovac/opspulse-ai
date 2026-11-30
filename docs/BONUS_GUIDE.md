# OpsPulse AI — Instructor Bonus Verification Guide

**Students / Group Members**: Atahan Timuray & Ahmet Akif Öcal
**Course**: MIS 233.01 Advanced Web Development, Boğaziçi University (Fall 2026)

This checklist provides the exact locations, UI evidence, and commands for verifying the **90% mandatory requirement** and **every Grafana bonus category**.

| Category | Points | Where to Verify in UI / Repo |
| --- | :---: | --- |
| **Mandatory Requirement** | **90%** | Every panel & datasource footer visibly displays `"Developed by Atahan Timuray & Ahmet Akif Öcal"`; all 4 plugins load cleanly in Grafana 13.2.4 (`/api/plugins/errors` returns `[]`). |
| **Datasource usage** | **+1** | Dashboard Panel #8 (*OpsPulse AI Forecast Studio — Existing Datasource*) uses Grafana's built-in `TestData DB` (`uid: trlxrdZVk`, `random_walk`). |
| **Datasource ops** | **+5** | `ahmedovac-opspulse-datasource`: REST JSON & CSV parsing, `timeseries` / `services` / `incidents` / `overview` / `custom` / `live_stream` modes, server-side `moving_avg` / `ema` / `delta` aggregations, incident `severity` filter, `$service`/`$metric` template variables, `secureJsonData` API key, and Go `CallResource` AI proxy. |
| **Datasource add** | **+5** | Custom Go + React/TS backend datasource plugin (`ahmedovac-opspulse-datasource`). |
| **Panel ops** | **+15** | `ahmedovac-opspulseai-panel`: real DataFrame rendering, 5 KPI sparkline cards, SVG `Area`/`Line`/`Bars` chart, hover crosshair tooltip, double-click metric isolation, AI anomaly markers, Holt forecast cone overlay, CSV/JSON client export, service matrix, incident timeline, and 15+ panel options. |
| **Additional panel** | **+2** | Two extra standalone panel plugins: `ahmedovac-opspulse-live-panel` (Panel #6) and `ahmedovac-opspulse-causal-panel` (Panels #7 & #8). |
| **AI (Client-Side JS + Hybrid)** | **+10** | Browser-native 4-stage `Causal-Pulse v1` engine (`clientAiEngine.ts` & `causalEngine.ts`) running live with zero external API keys + hybrid server-side OpenRouter Free LLM synthesis (`services/ai-gateway`). |
| **WebSocket** | **+5** | Pure Node.js RFC 6455 WebSocket server (`services/mock-api/src/wsServer.js`, `/ws/telemetry`) with live push ticks, `subscribe`, and interactive **Inject Live Chaos Spike** button in Panel #6 + `live_stream` RxJS mode in datasource. |
| **GitHub** | **+1** | Public GitHub repo: `https://github.com/Ahmedovac/opspulse-ai`. |
| **Documentation** | **+1** | `README.md`, `docs/AI_METHODOLOGY.md`, `docs/BONUS_GUIDE.md`, `docs/ARCHITECTURE.md`, `docs/DEMO.md`, `docs/SCREENSHOT_CHECKLIST.md`, `docs/VALIDATION_REPORT.md`. |
| **Good code** | **+3** | Strict TypeScript (`tsc --noEmit` 0 errors), ESLint (`0 errors, 0 warnings`), clean modular helpers, zero frontend secrets. |
| **Test** | **+1** | 5 Mock API HTTP+WS tests, 16 AI Gateway tests, Go backend tests, 23 Jest unit tests across all 4 plugins, Playwright `@grafana/plugin-e2e` suites, and `scripts/verify-runtime.mjs`. |
| **VBB** | **Qualitative** | Original client-side Granger causal inference + MAD/EWMA/CUSUM/Holt math, formal `AI_METHODOLOGY.md` with benchmark metrics, and zero-setup multi-stage Docker build. |
