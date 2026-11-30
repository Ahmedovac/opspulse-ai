package plugin

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/ahmedovac/opspulse/pkg/models"
	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/grafana/grafana-plugin-sdk-go/backend/instancemgmt"
	"github.com/grafana/grafana-plugin-sdk-go/backend/log"
)

var (
	_ backend.QueryDataHandler      = (*Datasource)(nil)
	_ backend.CheckHealthHandler    = (*Datasource)(nil)
	_ backend.CallResourceHandler   = (*Datasource)(nil)
	_ instancemgmt.InstanceDisposer = (*Datasource)(nil)
)

// NewDatasource creates a new OpsPulse datasource instance from Grafana settings.
func NewDatasource(_ context.Context, instanceSettings backend.DataSourceInstanceSettings) (instancemgmt.Instance, error) {
	settings, err := models.LoadPluginSettings(instanceSettings)
	if err != nil {
		return nil, err
	}
	return &Datasource{
		settings: settings,
	}, nil
}

// Datasource handles REST queries, health checks, and AI gateway proxy calls.
type Datasource struct {
	settings *models.PluginSettings
}

// Dispose cleans up datasource instance resources when settings change or Grafana shuts down.
func (d *Datasource) Dispose() {}

type queryModel struct {
	QueryMode       string `json:"queryMode"`
	Metric          string `json:"metric"`
	Service         string `json:"service"`
	Format          string `json:"format"`
	ResultFormat    string `json:"resultFormat"`
	Aggregation     string `json:"aggregation"`
	SmoothingWindow int    `json:"smoothingWindow"`
	Severity        string `json:"severity"`
	CustomPath      string `json:"customPath"`
	Limit           int    `json:"limit"`
	QueryText       string `json:"queryText"` // backward compatibility with scaffold
}

func (d *Datasource) resolveSettings(pCtx backend.PluginContext) (*models.PluginSettings, error) {
	if pCtx.DataSourceInstanceSettings != nil {
		return models.LoadPluginSettings(*pCtx.DataSourceInstanceSettings)
	}
	if d.settings != nil {
		return d.settings, nil
	}
	return models.LoadPluginSettings(backend.DataSourceInstanceSettings{})
}

// QueryData executes one or more queries in a Grafana dashboard/explore request.
func (d *Datasource) QueryData(ctx context.Context, req *backend.QueryDataRequest) (*backend.QueryDataResponse, error) {
	response := backend.NewQueryDataResponse()
	settings, err := d.resolveSettings(req.PluginContext)
	if err != nil {
		for _, q := range req.Queries {
			response.Responses[q.RefID] = backend.ErrDataResponse(backend.StatusBadRequest, err.Error())
		}
		return response, nil
	}

	if err := settings.Validate(); err != nil {
		for _, q := range req.Queries {
			response.Responses[q.RefID] = backend.ErrDataResponse(backend.StatusBadRequest, err.Error())
		}
		return response, nil
	}

	client := newAPIClient(
		settings.BaseURL,
		settings.Secrets.ApiKey,
		time.Duration(settings.TimeoutSeconds)*time.Second,
	)

	for _, q := range req.Queries {
		response.Responses[q.RefID] = d.query(ctx, client, settings, q)
	}

	return response, nil
}

func (d *Datasource) query(ctx context.Context, client *apiClient, settings *models.PluginSettings, query backend.DataQuery) backend.DataResponse {
	var qm queryModel
	if len(query.JSON) > 0 {
		if err := json.Unmarshal(query.JSON, &qm); err != nil {
			return backend.ErrDataResponse(backend.StatusBadRequest, fmt.Sprintf("invalid query json: %v", err))
		}
	}

	mode := strings.ToLower(strings.TrimSpace(qm.QueryMode))
	if mode == "" {
		mode = "timeseries"
	}
	format := strings.ToLower(strings.TrimSpace(qm.Format))
	if format != "csv" && format != "json" {
		format = settings.DefaultFormat
	}
	resultFormat := strings.ToLower(strings.TrimSpace(qm.ResultFormat))
	if resultFormat != "table" {
		resultFormat = "time_series"
	}
	metric := strings.TrimSpace(qm.Metric)
	if metric == "" {
		metric = "all"
	}
	service := strings.TrimSpace(qm.Service)
	if service == "" {
		service = "all"
	}
	limit := qm.Limit
	if limit <= 0 {
		limit = 50
	}

	fromTime := query.TimeRange.From.UTC()
	toTime := query.TimeRange.To.UTC()
	if fromTime.IsZero() || toTime.IsZero() || !toTime.After(fromTime) {
		toTime = time.Now().UTC()
		fromTime = toTime.Add(-6 * time.Hour)
	}
	intervalMs := query.Interval.Milliseconds()
	if intervalMs <= 0 {
		intervalMs = 60000
	}

	params := url.Values{}
	params.Set("from", fromTime.Format(time.RFC3339))
	params.Set("to", toTime.Format(time.RFC3339))
	params.Set("intervalMs", strconv.FormatInt(intervalMs, 10))
	params.Set("service", service)
	params.Set("format", format)

	var endpointPath string
	switch mode {
	case "timeseries":
		params.Set("metric", metric)
		agg := strings.ToLower(strings.TrimSpace(qm.Aggregation))
		if agg == "moving_avg" || agg == "ema" || agg == "delta" {
			params.Set("aggregation", agg)
			win := qm.SmoothingWindow
			if win < 2 {
				win = 5
			} else if win > 20 {
				win = 20
			}
			params.Set("window", strconv.Itoa(win))
		}
		endpointPath = "/api/v1/metrics/timeseries?" + params.Encode()
	case "services":
		endpointPath = "/api/v1/services?" + params.Encode()
	case "incidents":
		params.Set("limit", strconv.Itoa(limit))
		sev := strings.ToLower(strings.TrimSpace(qm.Severity))
		if sev == "critical" || sev == "high" || sev == "medium" || sev == "low" {
			params.Set("severity", sev)
		}
		endpointPath = "/api/v1/incidents?" + params.Encode()
	case "overview":
		endpointPath = "/api/v1/metrics/overview?" + params.Encode()
	case "live_stream":
		params.Set("metric", metric)
		endpointPath = "/api/v1/metrics/timeseries?" + params.Encode()
	case "custom":
		customPath := strings.TrimSpace(qm.CustomPath)
		if customPath == "" {
			return backend.ErrDataResponse(backend.StatusBadRequest, "customPath is required when queryMode is 'custom'")
		}
		if !strings.HasPrefix(customPath, "/") {
			customPath = "/" + customPath
		}
		endpointPath = customPath
	default:
		return backend.ErrDataResponse(backend.StatusBadRequest, fmt.Sprintf("unsupported queryMode %q", mode))
	}

	acceptHeader := "application/json"
	if format == "csv" || strings.HasSuffix(strings.SplitN(endpointPath, "?", 2)[0], ".csv") {
		acceptHeader = "text/csv"
	}

	body, contentType, status, err := client.get(ctx, endpointPath, acceptHeader)
	if err != nil {
		log.DefaultLogger.Error("OpsPulse query failed", "refId", query.RefID, "endpoint", endpointPath, "error", err)
		errStatus := backend.StatusInternal
		if status == http.StatusUnauthorized || status == http.StatusForbidden {
			errStatus = backend.StatusUnauthorized
		} else if status >= 400 && status < 500 {
			errStatus = backend.StatusBadRequest
		}
		return backend.ErrDataResponse(errStatus, err.Error())
	}

	isCSV := format == "csv" || strings.Contains(strings.ToLower(contentType), "text/csv") ||
		strings.HasSuffix(strings.SplitN(endpointPath, "?", 2)[0], ".csv")

	switch mode {
	case "timeseries", "live_stream":
		if isCSV {
			parsedFrames, pErr := parseTimeSeriesCSV(body, resultFormat, query.RefID)
			if pErr != nil {
				return backend.ErrDataResponse(backend.StatusInternal, pErr.Error())
			}
			return backend.DataResponse{Frames: parsedFrames}
		}
		parsedFrames, pErr := parseTimeSeriesJSON(body, resultFormat, query.RefID)
		if pErr != nil {
			return backend.ErrDataResponse(backend.StatusInternal, pErr.Error())
		}
		return backend.DataResponse{Frames: parsedFrames}

	case "services":
		if isCSV {
			parsedFrames, pErr := parseGenericCSV("services", body, query.RefID, "services")
			if pErr != nil {
				return backend.ErrDataResponse(backend.StatusInternal, pErr.Error())
			}
			return backend.DataResponse{Frames: parsedFrames}
		}
		parsedFrames, pErr := parseServicesJSON(body, query.RefID)
		if pErr != nil {
			return backend.ErrDataResponse(backend.StatusInternal, pErr.Error())
		}
		return backend.DataResponse{Frames: parsedFrames}

	case "incidents":
		if isCSV {
			parsedFrames, pErr := parseGenericCSV("incidents", body, query.RefID, "incidents")
			if pErr != nil {
				return backend.ErrDataResponse(backend.StatusInternal, pErr.Error())
			}
			return backend.DataResponse{Frames: parsedFrames}
		}
		parsedFrames, pErr := parseIncidentsJSON(body, query.RefID)
		if pErr != nil {
			return backend.ErrDataResponse(backend.StatusInternal, pErr.Error())
		}
		return backend.DataResponse{Frames: parsedFrames}

	case "overview":
		if isCSV {
			parsedFrames, pErr := parseGenericCSV("overview", body, query.RefID, "overview")
			if pErr != nil {
				return backend.ErrDataResponse(backend.StatusInternal, pErr.Error())
			}
			return backend.DataResponse{Frames: parsedFrames}
		}
		parsedFrames, pErr := parseOverviewJSON(body, query.RefID)
		if pErr != nil {
			return backend.ErrDataResponse(backend.StatusInternal, pErr.Error())
		}
		return backend.DataResponse{Frames: parsedFrames}

	case "custom":
		if isCSV {
			parsedFrames, pErr := parseGenericCSV("custom_csv", body, query.RefID, "custom")
			if pErr != nil {
				return backend.ErrDataResponse(backend.StatusInternal, pErr.Error())
			}
			return backend.DataResponse{Frames: parsedFrames}
		}
		if strings.Contains(string(body), `"datapoints"`) {
			if parsedFrames, pErr := parseTimeSeriesJSON(body, resultFormat, query.RefID); pErr == nil {
				return backend.DataResponse{Frames: parsedFrames}
			}
		}
		if strings.Contains(string(body), `"services"`) {
			if parsedFrames, pErr := parseServicesJSON(body, query.RefID); pErr == nil {
				return backend.DataResponse{Frames: parsedFrames}
			}
		}
		if strings.Contains(string(body), `"incidents"`) {
			if parsedFrames, pErr := parseIncidentsJSON(body, query.RefID); pErr == nil {
				return backend.DataResponse{Frames: parsedFrames}
			}
		}
		parsedFrames, pErr := parseOverviewJSON(body, query.RefID)
		if pErr != nil {
			return backend.ErrDataResponse(backend.StatusInternal, fmt.Sprintf("unable to convert custom JSON response to DataFrame: %v", pErr))
		}
		return backend.DataResponse{Frames: parsedFrames}
	}

	return backend.DataResponse{}
}

// CheckHealth validates datasource configuration and verifies REST API connectivity & authentication.
func (d *Datasource) CheckHealth(ctx context.Context, req *backend.CheckHealthRequest) (*backend.CheckHealthResult, error) {
	settings, err := d.resolveSettings(req.PluginContext)
	if err != nil {
		return &backend.CheckHealthResult{
			Status:  backend.HealthStatusError,
			Message: "Unable to load settings: " + err.Error(),
		}, nil
	}

	if err := settings.Validate(); err != nil {
		return &backend.CheckHealthResult{
			Status:  backend.HealthStatusError,
			Message: err.Error(),
		}, nil
	}

	if settings.Secrets == nil || settings.Secrets.ApiKey == "" {
		return &backend.CheckHealthResult{
			Status:  backend.HealthStatusError,
			Message: "API key is missing",
		}, nil
	}

	client := newAPIClient(
		settings.BaseURL,
		settings.Secrets.ApiKey,
		time.Duration(settings.TimeoutSeconds)*time.Second,
	)

	started := time.Now()
	_, _, _, err = client.get(ctx, "/api/v1/health", "application/json")
	if err != nil {
		return &backend.CheckHealthResult{
			Status:  backend.HealthStatusError,
			Message: err.Error(),
		}, nil
	}
	latency := time.Since(started).Round(time.Millisecond)

	return &backend.CheckHealthResult{
		Status:  backend.HealthStatusOk,
		Message: fmt.Sprintf("OpsPulse API connected at %s (%s)", settings.BaseURL, latency),
	}, nil
}

// CallResource proxies AI Gateway requests from the Grafana panel through the server-side Go backend
// so the browser never needs direct container network access or external credentials.
func (d *Datasource) CallResource(ctx context.Context, req *backend.CallResourceRequest, sender backend.CallResourceResponseSender) error {
	settings, err := d.resolveSettings(req.PluginContext)
	if err != nil {
		return sender.Send(&backend.CallResourceResponse{
			Status: http.StatusInternalServerError,
			Headers: map[string][]string{
				"Content-Type": {"application/json"},
			},
			Body: mustMarshalJSON(map[string]string{
				"error":   "settings_error",
				"message": err.Error(),
			}),
		})
	}

	if err := settings.Validate(); err != nil {
		return sender.Send(&backend.CallResourceResponse{
			Status: http.StatusBadRequest,
			Headers: map[string][]string{
				"Content-Type": {"application/json"},
			},
			Body: mustMarshalJSON(map[string]string{
				"error":   "invalid_configuration",
				"message": err.Error(),
			}),
		})
	}

	client := newAPIClient(
		settings.BaseURL,
		settings.Secrets.ApiKey,
		time.Duration(settings.TimeoutSeconds)*time.Second,
	)

	cleanPath := strings.TrimPrefix(req.Path, "/")

	switch {
	case req.Method == http.MethodPost && cleanPath == "ai/analyze":
		gwEndpoint := settings.AIGatewayURL + "/api/analyze"
		body, contentType, status, err := client.postJSON(ctx, gwEndpoint, req.Body, 45*time.Second)
		if err != nil {
			return sender.Send(&backend.CallResourceResponse{
				Status: http.StatusBadGateway,
				Headers: map[string][]string{
					"Content-Type": {"application/json"},
				},
				Body: mustMarshalJSON(map[string]string{
					"error":   "ai_gateway_unreachable",
					"message": err.Error(),
				}),
			})
		}
		if contentType == "" {
			contentType = "application/json"
		}
		return sender.Send(&backend.CallResourceResponse{
			Status: status,
			Headers: map[string][]string{
				"Content-Type": {contentType},
			},
			Body: body,
		})

	case req.Method == http.MethodGet && cleanPath == "ai/health":
		gwClient := newAPIClient(settings.AIGatewayURL, "", 5*time.Second)
		body, _, status, err := gwClient.get(ctx, "/health", "application/json")
		if err != nil {
			return sender.Send(&backend.CallResourceResponse{
				Status: http.StatusBadGateway,
				Headers: map[string][]string{
					"Content-Type": {"application/json"},
				},
				Body: mustMarshalJSON(map[string]string{
					"error":   "ai_gateway_unreachable",
					"message": err.Error(),
				}),
			})
		}
		return sender.Send(&backend.CallResourceResponse{
			Status: status,
			Headers: map[string][]string{
				"Content-Type": {"application/json"},
			},
			Body: body,
		})

	default:
		return sender.Send(&backend.CallResourceResponse{
			Status: http.StatusNotFound,
			Headers: map[string][]string{
				"Content-Type": {"application/json"},
			},
			Body: mustMarshalJSON(map[string]string{
				"error":   "not_found",
				"message": fmt.Sprintf("Unknown resource route %s %s", req.Method, req.Path),
			}),
		})
	}
}

func mustMarshalJSON(v any) []byte {
	b, _ := json.Marshal(v)
	return b
}
