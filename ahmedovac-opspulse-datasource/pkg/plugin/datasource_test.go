package plugin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
)

func buildPluginContext(baseURL, gwURL, apiKey string, timeoutSec int) backend.PluginContext {
	jsonCfg, _ := json.Marshal(map[string]any{
		"baseUrl":        baseURL,
		"aiGatewayUrl":   gwURL,
		"timeoutSeconds": timeoutSec,
	})
	secrets := map[string]string{}
	if apiKey != "" {
		secrets["apiKey"] = apiKey
	}
	return backend.PluginContext{
		DataSourceInstanceSettings: &backend.DataSourceInstanceSettings{
			JSONData:                jsonCfg,
			DecryptedSecureJSONData: secrets,
		},
	}
}

func TestCheckHealthValidationAndHTTP(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/health" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("X-API-Key") != "valid-key" {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"error":"unauthorized","message":"Invalid API key"}`))
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","authenticated":true}`))
	}))
	defer srv.Close()

	ds := Datasource{}

	// 1. Missing API key
	res, err := ds.CheckHealth(context.Background(), &backend.CheckHealthRequest{
		PluginContext: buildPluginContext(srv.URL, "", "", 5),
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.Status != backend.HealthStatusError || !strings.Contains(res.Message, "API key is missing") {
		t.Fatalf("expected missing API key error, got %+v", res)
	}

	// 2. Unauthorized key
	res, err = ds.CheckHealth(context.Background(), &backend.CheckHealthRequest{
		PluginContext: buildPluginContext(srv.URL, "", "wrong-key", 5),
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.Status != backend.HealthStatusError || !strings.Contains(res.Message, "401") {
		t.Fatalf("expected 401 error, got %+v", res)
	}

	// 3. Invalid Base URL
	res, err = ds.CheckHealth(context.Background(), &backend.CheckHealthRequest{
		PluginContext: buildPluginContext("not-a-url", "", "valid-key", 5),
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.Status != backend.HealthStatusError || !strings.Contains(res.Message, "invalid API Base URL") {
		t.Fatalf("expected invalid URL error, got %+v", res)
	}

	// 4. Healthy connection
	res, err = ds.CheckHealth(context.Background(), &backend.CheckHealthRequest{
		PluginContext: buildPluginContext(srv.URL, "", "valid-key", 5),
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.Status != backend.HealthStatusOk {
		t.Fatalf("expected HealthStatusOk, got %+v", res)
	}
}

func TestQueryDataJSONAndCSV(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-API-Key") != "valid-key" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch r.URL.Path {
		case "/api/v1/metrics/timeseries":
			if r.URL.Query().Get("aggregation") == "ema" && r.URL.Query().Get("window") != "4" {
				t.Errorf("expected window=4 when aggregation=ema, got %q", r.URL.Query().Get("window"))
			}
			if r.URL.Query().Get("format") == "csv" {
				w.Header().Set("Content-Type", "text/csv")
				_, _ = w.Write([]byte("timestamp,service,metric,value,unit\n2026-11-10T10:00:00Z,api-gateway,cpu_usage,42.5,percent\n2026-11-10T10:05:00Z,api-gateway,cpu_usage,55.0,percent\n"))
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{
				"datapoints": [
					{"timestamp":"2026-11-10T10:00:00Z","service":"cluster-all","metric":"cpu_usage","value":48.2,"unit":"percent"},
					{"timestamp":"2026-11-10T10:05:00Z","service":"cluster-all","metric":"cpu_usage","value":61.4,"unit":"percent"},
					{"timestamp":"2026-11-10T10:00:00Z","service":"cluster-all","metric":"api_latency","value":82.0,"unit":"ms"}
				]
			}`))
		case "/api/v1/services":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{
				"timestamp":"2026-11-10T10:05:00Z",
				"services":[
					{"service":"api-gateway","status":"healthy","region":"us-east-1","cpu_usage":46.2,"memory_usage":60.1,"api_latency_ms":68.4,"error_rate_pct":0.42,"throughput_rps":1450,"uptime_pct":99.98,"last_updated":"2026-11-10T10:05:00Z"}
				]
			}`))
		case "/api/v1/incidents":
			if r.URL.Query().Get("severity") == "high" {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"incidents":[{"id":"INC-1002","timestamp":"2026-11-10T10:00:00Z","resolved_at":null,"severity":"high","status":"active","service":"auth-service","title":"Latency spike","summary":"High latency","affected_metric":"api_latency","peak_value":240,"duration_minutes":8}]}`))
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{
				"incidents":[
					{"id":"INC-1001","timestamp":"2026-11-10T10:00:00Z","resolved_at":null,"severity":"critical","status":"active","service":"inference-worker","title":"CPU saturation","summary":"High CPU load","affected_metric":"cpu_usage","peak_value":92.1,"duration_minutes":8}
				]
			}`))
		case "/api/v1/metrics/overview":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{
				"timestamp":"2026-11-10T10:05:00Z",
				"overall_status":"degraded",
				"health_score":81.5,
				"cpu_usage":64.2,
				"memory_usage":71.0,
				"api_latency_ms":115.2,
				"error_rate_pct":1.2,
				"request_throughput_rps":5420,
				"active_incidents":1,
				"total_incidents_in_window":2,
				"healthy_services":4,
				"degraded_services":1,
				"critical_services":0,
				"total_services":5
			}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	ds := Datasource{}
	pCtx := buildPluginContext(srv.URL, "", "valid-key", 5)
	tr := backend.TimeRange{
		From: time.Date(2026, 11, 10, 10, 0, 0, 0, time.UTC),
		To:   time.Date(2026, 11, 10, 11, 0, 0, 0, time.UTC),
	}

	resp, err := ds.QueryData(context.Background(), &backend.QueryDataRequest{
		PluginContext: pCtx,
		Queries: []backend.DataQuery{
			{RefID: "A", TimeRange: tr, Interval: time.Minute, JSON: []byte(`{"queryMode":"timeseries","format":"json","resultFormat":"time_series"}`)},
			{RefID: "B", TimeRange: tr, Interval: time.Minute, JSON: []byte(`{"queryMode":"timeseries","format":"csv","resultFormat":"time_series"}`)},
			{RefID: "C", TimeRange: tr, Interval: time.Minute, JSON: []byte(`{"queryMode":"services","format":"json"}`)},
			{RefID: "D", TimeRange: tr, Interval: time.Minute, JSON: []byte(`{"queryMode":"incidents","format":"json"}`)},
			{RefID: "E", TimeRange: tr, Interval: time.Minute, JSON: []byte(`{"queryMode":"overview","format":"json"}`)},
			{RefID: "F", TimeRange: tr, Interval: time.Minute, JSON: []byte(`{"queryMode":"timeseries","format":"json","resultFormat":"table"}`)},
			{RefID: "G", TimeRange: tr, Interval: time.Minute, JSON: []byte(`{"queryMode":"timeseries","format":"json","aggregation":"ema","smoothingWindow":4}`)},
			{RefID: "H", TimeRange: tr, Interval: time.Minute, JSON: []byte(`{"queryMode":"incidents","format":"json","severity":"high"}`)},
		},
	})
	if err != nil {
		t.Fatalf("QueryData error: %v", err)
	}

	if len(resp.Responses["A"].Frames) != 2 {
		t.Fatalf("expected 2 timeseries frames for A, got %d", len(resp.Responses["A"].Frames))
	}
	if len(resp.Responses["B"].Frames) != 1 || resp.Responses["B"].Frames[0].Rows() != 2 {
		t.Fatalf("expected 1 CSV timeseries frame with 2 rows for B, got %+v", resp.Responses["B"].Frames)
	}
	if len(resp.Responses["C"].Frames) != 1 || resp.Responses["C"].Frames[0].Rows() != 1 {
		t.Fatalf("expected services frame with 1 row for C")
	}
	if len(resp.Responses["D"].Frames) != 1 || resp.Responses["D"].Frames[0].Rows() != 1 {
		t.Fatalf("expected incidents frame with 1 row for D")
	}
	if len(resp.Responses["E"].Frames) != 1 || resp.Responses["E"].Frames[0].Rows() != 1 {
		t.Fatalf("expected overview frame with 1 row for E")
	}
	if len(resp.Responses["F"].Frames) != 1 || resp.Responses["F"].Frames[0].Rows() != 3 {
		t.Fatalf("expected table frame with 3 rows for F")
	}
	if len(resp.Responses["G"].Frames) != 2 {
		t.Fatalf("expected 2 timeseries frames for G with ema aggregation, got %d", len(resp.Responses["G"].Frames))
	}
	if len(resp.Responses["H"].Frames) != 1 || resp.Responses["H"].Frames[0].Rows() != 1 {
		t.Fatalf("expected 1 filtered incident frame for H")
	}
}

func TestQueryDataTimeoutAndCallResourceProxy(t *testing.T) {
	slowSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		time.Sleep(1500 * time.Millisecond)
		w.WriteHeader(http.StatusOK)
	}))
	defer slowSrv.Close()

	gwSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/health" {
			_, _ = w.Write([]byte(`{"status":"ok"}`))
			return
		}
		if r.URL.Path == "/api/analyze" && r.Method == http.MethodPost {
			_, _ = w.Write([]byte(`{"analysis":{"severity":"high"}}`))
			return
		}
		http.NotFound(w, r)
	}))
	defer gwSrv.Close()

	ds := Datasource{}
	pCtx := buildPluginContext(slowSrv.URL, gwSrv.URL, "valid-key", 1)

	resp, err := ds.QueryData(context.Background(), &backend.QueryDataRequest{
		PluginContext: pCtx,
		Queries:       []backend.DataQuery{{RefID: "A", JSON: []byte(`{"queryMode":"timeseries"}`)}},
	})
	if err != nil {
		t.Fatalf("unexpected QueryData err: %v", err)
	}
	if resp.Responses["A"].Error == nil || !strings.Contains(resp.Responses["A"].Error.Error(), "timed out") {
		t.Fatalf("expected timeout error, got %v", resp.Responses["A"].Error)
	}

	var sent *backend.CallResourceResponse
	sender := backend.CallResourceResponseSenderFunc(func(r *backend.CallResourceResponse) error {
		sent = r
		return nil
	})
	err = ds.CallResource(context.Background(), &backend.CallResourceRequest{
		PluginContext: pCtx,
		Path:          "ai/analyze",
		Method:        http.MethodPost,
		Body:          []byte(`{"kpis":{"cpu_usage":88}}`),
	}, sender)
	if err != nil {
		t.Fatalf("CallResource error: %v", err)
	}
	if sent == nil || sent.Status != http.StatusOK || !strings.Contains(string(sent.Body), `"severity":"high"`) {
		t.Fatalf("unexpected CallResource response: %+v", sent)
	}
}
