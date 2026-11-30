# OpsPulse Data Source (`ahmedovac-opspulse-datasource`)

Grafana 13.2+ backend data source plugin combining a Go SDK backend (`pkg/`) and React/TypeScript frontend (`src/`).

> **Authors**: Developed by Atahan Timuray & Ahmet Akif Öcal (MIS 233.01, Boğaziçi University)

## Capabilities
- **Query Modes**: `timeseries`, `live_stream` (RxJS WebSocket), `services`, `incidents`, `overview`, and `custom` relative REST paths.
- **Wire & Frame Formats**: Parses both JSON and RFC 4180 CSV into typed Grafana `time_series` and `table` DataFrames.
- **Server-Side Ops**: Forwards `aggregation` (`none`, `moving_avg`, `ema`, `delta`), `window`, and incident `severity` filters plus `$service` / `$metric` template variable interpolation.
- **Security & AI Proxy**: Stores API keys exclusively in Grafana `secureJsonData` and proxies AI analysis requests via Go `CallResource` (`/resources/ai/analyze`).

## Local Development & Verification

```bash
npm ci
npm run typecheck
npm run lint
npm run test:ci
npm run build
go test -count=1 -v ./pkg/...
```
