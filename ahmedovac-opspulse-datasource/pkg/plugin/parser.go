package plugin

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/grafana/grafana-plugin-sdk-go/data"
)

type timeSeriesAPIResponse struct {
	From       string                `json:"from"`
	To         string                `json:"to"`
	IntervalMs int64                 `json:"intervalMs"`
	Metric     string                `json:"metric"`
	Service    string                `json:"service"`
	Datapoints []timeSeriesDatapoint `json:"datapoints"`
}

type timeSeriesDatapoint struct {
	Timestamp   string  `json:"timestamp"`
	TimestampMs int64   `json:"timestampMs"`
	Service     string  `json:"service"`
	Metric      string  `json:"metric"`
	Value       float64 `json:"value"`
	Unit        string  `json:"unit"`
}

type servicesAPIResponse struct {
	Timestamp string           `json:"timestamp"`
	Services  []serviceHealth  `json:"services"`
}

type serviceHealth struct {
	Service       string  `json:"service"`
	Status        string  `json:"status"`
	Region        string  `json:"region"`
	CPUUsage      float64 `json:"cpu_usage"`
	MemoryUsage   float64 `json:"memory_usage"`
	APILatencyMs  float64 `json:"api_latency_ms"`
	ErrorRatePct  float64 `json:"error_rate_pct"`
	ThroughputRPS float64 `json:"throughput_rps"`
	UptimePct     float64 `json:"uptime_pct"`
	LastUpdated   string  `json:"last_updated"`
}

type incidentsAPIResponse struct {
	Incidents []incidentRecord `json:"incidents"`
}

type incidentRecord struct {
	ID              string  `json:"id"`
	Timestamp       string  `json:"timestamp"`
	ResolvedAt      *string `json:"resolved_at"`
	Severity        string  `json:"severity"`
	Status          string  `json:"status"`
	Service         string  `json:"service"`
	Title           string  `json:"title"`
	Summary         string  `json:"summary"`
	AffectedMetric  string  `json:"affected_metric"`
	PeakValue       float64 `json:"peak_value"`
	DurationMinutes int64   `json:"duration_minutes"`
}

type overviewAPIResponse struct {
	Timestamp              string  `json:"timestamp"`
	OverallStatus          string  `json:"overall_status"`
	HealthScore            float64 `json:"health_score"`
	CPUUsage               float64 `json:"cpu_usage"`
	MemoryUsage            float64 `json:"memory_usage"`
	APILatencyMs           float64 `json:"api_latency_ms"`
	ErrorRatePct           float64 `json:"error_rate_pct"`
	RequestThroughputRPS   float64 `json:"request_throughput_rps"`
	ActiveIncidents        int64   `json:"active_incidents"`
	TotalIncidentsInWindow int64   `json:"total_incidents_in_window"`
	HealthyServices        int64   `json:"healthy_services"`
	DegradedServices       int64   `json:"degraded_services"`
	CriticalServices       int64   `json:"critical_services"`
	TotalServices          int64   `json:"total_services"`
}

func parseTimeSeriesJSON(body []byte, resultFormat string, refID string) (data.Frames, error) {
	var parsed timeSeriesAPIResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, fmt.Errorf("failed to parse time-series JSON: %w", err)
	}
	return datapointsToFrames(parsed.Datapoints, resultFormat, refID)
}

func parseTimeSeriesCSV(body []byte, resultFormat string, refID string) (data.Frames, error) {
	records, err := readCSVRecords(body)
	if err != nil {
		return nil, err
	}
	if len(records) <= 1 {
		return data.Frames{}, nil
	}

	headers := normalizeHeaders(records[0])
	idxTime := findHeader(headers, "timestamp", "time", "ts")
	idxService := findHeader(headers, "service", "host", "node")
	idxMetric := findHeader(headers, "metric", "name")
	idxValue := findHeader(headers, "value", "val")
	idxUnit := findHeader(headers, "unit")

	if idxTime >= 0 && idxMetric >= 0 && idxValue >= 0 {
		points := make([]timeSeriesDatapoint, 0, len(records)-1)
		for i, row := range records[1:] {
			if len(row) <= idxValue || len(row) <= idxTime || len(row) <= idxMetric {
				continue
			}
			val, err := strconv.ParseFloat(strings.TrimSpace(row[idxValue]), 64)
			if err != nil {
				return nil, fmt.Errorf("invalid numeric value on CSV row %d: %w", i+2, err)
			}
			svc := "cluster-all"
			if idxService >= 0 && idxService < len(row) && strings.TrimSpace(row[idxService]) != "" {
				svc = strings.TrimSpace(row[idxService])
			}
			unit := ""
			if idxUnit >= 0 && idxUnit < len(row) {
				unit = strings.TrimSpace(row[idxUnit])
			}
			points = append(points, timeSeriesDatapoint{
				Timestamp: strings.TrimSpace(row[idxTime]),
				Service:   svc,
				Metric:    strings.TrimSpace(row[idxMetric]),
				Value:     val,
				Unit:      unit,
			})
		}
		return datapointsToFrames(points, resultFormat, refID)
	}

	// Fallback: generic CSV table
	frame, err := csvRecordsToTableFrame("timeseries_csv", records, refID, "timeseries")
	if err != nil {
		return nil, err
	}
	return data.Frames{frame}, nil
}

func datapointsToFrames(points []timeSeriesDatapoint, resultFormat string, refID string) (data.Frames, error) {
	if resultFormat == "table" {
		times := make([]time.Time, 0, len(points))
		services := make([]string, 0, len(points))
		metrics := make([]string, 0, len(points))
		values := make([]float64, 0, len(points))
		units := make([]string, 0, len(points))

		for _, dp := range points {
			t, err := parseFlexibleTime(dp.Timestamp, dp.TimestampMs)
			if err != nil {
				return nil, fmt.Errorf("invalid timestamp %q in datapoint: %w", dp.Timestamp, err)
			}
			times = append(times, t)
			services = append(services, dp.Service)
			metrics = append(metrics, dp.Metric)
			values = append(values, dp.Value)
			units = append(units, dp.Unit)
		}

		frame := data.NewFrame("timeseries",
			data.NewField("time", nil, times),
			data.NewField("service", nil, services),
			data.NewField("metric", nil, metrics),
			data.NewField("value", nil, values),
			data.NewField("unit", nil, units),
		)
		frame.RefID = refID
		frame.SetMeta(&data.FrameMeta{
			Type:   data.FrameTypeTable,
			Custom: map[string]any{"opspulseKind": "timeseries_table"},
		})
		return data.Frames{frame}, nil
	}

	type seriesKey struct {
		service string
		metric  string
	}
	type seriesBucket struct {
		key    seriesKey
		unit   string
		times  []time.Time
		values []float64
	}

	buckets := make(map[seriesKey]*seriesBucket)
	var keys []seriesKey

	for _, dp := range points {
		t, err := parseFlexibleTime(dp.Timestamp, dp.TimestampMs)
		if err != nil {
			return nil, fmt.Errorf("invalid timestamp %q in datapoint: %w", dp.Timestamp, err)
		}
		k := seriesKey{service: dp.Service, metric: dp.Metric}
		b, exists := buckets[k]
		if !exists {
			b = &seriesBucket{key: k, unit: dp.Unit}
			buckets[k] = b
			keys = append(keys, k)
		}
		b.times = append(b.times, t)
		b.values = append(b.values, dp.Value)
	}

	sort.Slice(keys, func(i, j int) bool {
		if keys[i].service == keys[j].service {
			return keys[i].metric < keys[j].metric
		}
		return keys[i].service < keys[j].service
	})

	frames := make(data.Frames, 0, len(keys))
	for _, k := range keys {
		b := buckets[k]
		displayName := metricDisplayName(k.metric)
		if k.service != "" && k.service != "cluster-all" {
			displayName = fmt.Sprintf("%s (%s)", displayName, k.service)
		}
		valueField := data.NewField(k.metric, data.Labels{
			"metric":  k.metric,
			"service": k.service,
		}, b.values)
		valueField.Config = &data.FieldConfig{
			DisplayNameFromDS: displayName,
			Unit:              grafanaUnitFor(b.unit, k.metric),
		}

		frameName := fmt.Sprintf("%s:%s", k.service, k.metric)
		frame := data.NewFrame(frameName,
			data.NewField("time", nil, b.times),
			valueField,
		)
		frame.RefID = refID
		frame.SetMeta(&data.FrameMeta{
			Type:   data.FrameTypeTimeSeriesMulti,
			Custom: map[string]any{"opspulseKind": "timeseries", "metric": k.metric, "service": k.service},
		})
		frames = append(frames, frame)
	}

	return frames, nil
}

func parseServicesJSON(body []byte, refID string) (data.Frames, error) {
	var parsed servicesAPIResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, fmt.Errorf("failed to parse services JSON: %w", err)
	}

	n := len(parsed.Services)
	svcNames := make([]string, n)
	statuses := make([]string, n)
	regions := make([]string, n)
	cpus := make([]float64, n)
	mems := make([]float64, n)
	lats := make([]float64, n)
	errs := make([]float64, n)
	rpss := make([]float64, n)
	uptimes := make([]float64, n)
	updated := make([]time.Time, n)

	for i, s := range parsed.Services {
		svcNames[i] = s.Service
		statuses[i] = s.Status
		regions[i] = s.Region
		cpus[i] = s.CPUUsage
		mems[i] = s.MemoryUsage
		lats[i] = s.APILatencyMs
		errs[i] = s.ErrorRatePct
		rpss[i] = s.ThroughputRPS
		uptimes[i] = s.UptimePct
		t, err := parseFlexibleTime(s.LastUpdated, 0)
		if err != nil {
			t = time.Now().UTC()
		}
		updated[i] = t
	}

	frame := data.NewFrame("services",
		data.NewField("service", nil, svcNames),
		data.NewField("status", nil, statuses),
		data.NewField("region", nil, regions),
		withUnit(data.NewField("cpu_usage", nil, cpus), "percent"),
		withUnit(data.NewField("memory_usage", nil, mems), "percent"),
		withUnit(data.NewField("api_latency_ms", nil, lats), "ms"),
		withUnit(data.NewField("error_rate_pct", nil, errs), "percent"),
		withUnit(data.NewField("throughput_rps", nil, rpss), "reqps"),
		withUnit(data.NewField("uptime_pct", nil, uptimes), "percent"),
		data.NewField("last_updated", nil, updated),
	)
	frame.RefID = refID
	frame.SetMeta(&data.FrameMeta{
		Type:   data.FrameTypeTable,
		Custom: map[string]any{"opspulseKind": "services"},
	})
	return data.Frames{frame}, nil
}

func parseIncidentsJSON(body []byte, refID string) (data.Frames, error) {
	var parsed incidentsAPIResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, fmt.Errorf("failed to parse incidents JSON: %w", err)
	}

	n := len(parsed.Incidents)
	ids := make([]string, n)
	timestamps := make([]time.Time, n)
	resolvedAts := make([]*time.Time, n)
	severities := make([]string, n)
	statuses := make([]string, n)
	services := make([]string, n)
	titles := make([]string, n)
	summaries := make([]string, n)
	metrics := make([]string, n)
	peaks := make([]float64, n)
	durations := make([]int64, n)

	for i, inc := range parsed.Incidents {
		ids[i] = inc.ID
		t, err := parseFlexibleTime(inc.Timestamp, 0)
		if err != nil {
			return nil, fmt.Errorf("invalid incident timestamp %q: %w", inc.Timestamp, err)
		}
		timestamps[i] = t
		if inc.ResolvedAt != nil && *inc.ResolvedAt != "" {
			rt, rErr := parseFlexibleTime(*inc.ResolvedAt, 0)
			if rErr == nil {
				resolvedAts[i] = &rt
			}
		}
		severities[i] = inc.Severity
		statuses[i] = inc.Status
		services[i] = inc.Service
		titles[i] = inc.Title
		summaries[i] = inc.Summary
		metrics[i] = inc.AffectedMetric
		peaks[i] = inc.PeakValue
		durations[i] = inc.DurationMinutes
	}

	frame := data.NewFrame("incidents",
		data.NewField("id", nil, ids),
		data.NewField("timestamp", nil, timestamps),
		data.NewField("resolved_at", nil, resolvedAts),
		data.NewField("severity", nil, severities),
		data.NewField("status", nil, statuses),
		data.NewField("service", nil, services),
		data.NewField("title", nil, titles),
		data.NewField("summary", nil, summaries),
		data.NewField("affected_metric", nil, metrics),
		data.NewField("peak_value", nil, peaks),
		data.NewField("duration_minutes", nil, durations),
	)
	frame.RefID = refID
	frame.SetMeta(&data.FrameMeta{
		Type:   data.FrameTypeTable,
		Custom: map[string]any{"opspulseKind": "incidents"},
	})
	return data.Frames{frame}, nil
}

func parseOverviewJSON(body []byte, refID string) (data.Frames, error) {
	var ov overviewAPIResponse
	if err := json.Unmarshal(body, &ov); err != nil {
		return nil, fmt.Errorf("failed to parse overview JSON: %w", err)
	}

	t, err := parseFlexibleTime(ov.Timestamp, 0)
	if err != nil {
		t = time.Now().UTC()
	}

	frame := data.NewFrame("overview",
		data.NewField("timestamp", nil, []time.Time{t}),
		data.NewField("overall_status", nil, []string{ov.OverallStatus}),
		withUnit(data.NewField("health_score", nil, []float64{ov.HealthScore}), "percent"),
		withUnit(data.NewField("cpu_usage", nil, []float64{ov.CPUUsage}), "percent"),
		withUnit(data.NewField("memory_usage", nil, []float64{ov.MemoryUsage}), "percent"),
		withUnit(data.NewField("api_latency_ms", nil, []float64{ov.APILatencyMs}), "ms"),
		withUnit(data.NewField("error_rate_pct", nil, []float64{ov.ErrorRatePct}), "percent"),
		withUnit(data.NewField("request_throughput_rps", nil, []float64{ov.RequestThroughputRPS}), "reqps"),
		data.NewField("active_incidents", nil, []int64{ov.ActiveIncidents}),
		data.NewField("total_incidents_in_window", nil, []int64{ov.TotalIncidentsInWindow}),
		data.NewField("healthy_services", nil, []int64{ov.HealthyServices}),
		data.NewField("degraded_services", nil, []int64{ov.DegradedServices}),
		data.NewField("critical_services", nil, []int64{ov.CriticalServices}),
		data.NewField("total_services", nil, []int64{ov.TotalServices}),
	)
	frame.RefID = refID
	frame.SetMeta(&data.FrameMeta{
		Type:   data.FrameTypeTable,
		Custom: map[string]any{"opspulseKind": "overview"},
	})
	return data.Frames{frame}, nil
}

func parseGenericCSV(name string, body []byte, refID string, kind string) (data.Frames, error) {
	records, err := readCSVRecords(body)
	if err != nil {
		return nil, err
	}
	if len(records) == 0 {
		return data.Frames{}, nil
	}
	frame, err := csvRecordsToTableFrame(name, records, refID, kind)
	if err != nil {
		return nil, err
	}
	return data.Frames{frame}, nil
}

func csvRecordsToTableFrame(name string, records [][]string, refID string, kind string) (*data.Frame, error) {
	headers := records[0]
	rows := records[1:]
	frame := data.NewFrame(name)
	frame.RefID = refID
	frame.SetMeta(&data.FrameMeta{
		Type:   data.FrameTypeTable,
		Custom: map[string]any{"opspulseKind": kind},
	})

	for colIdx, colName := range headers {
		colName = strings.TrimSpace(colName)
		if colName == "" {
			colName = fmt.Sprintf("col_%d", colIdx)
		}
		colValues := make([]string, len(rows))
		for rowIdx, row := range rows {
			if colIdx < len(row) {
				colValues[rowIdx] = strings.TrimSpace(row[colIdx])
			}
		}
		frame.Fields = append(frame.Fields, buildTypedCSVField(colName, colValues))
	}
	return frame, nil
}

func buildTypedCSVField(colName string, values []string) *data.Field {
	lowerName := strings.ToLower(colName)
	isTimeHeader := lowerName == "time" || lowerName == "timestamp" || lowerName == "resolved_at" || lowerName == "last_updated"

	if isTimeHeader {
		hasEmpty := false
		parsed := make([]*time.Time, len(values))
		allTime := true
		for i, v := range values {
			if v == "" {
				hasEmpty = true
				continue
			}
			t, err := parseFlexibleTime(v, 0)
			if err != nil {
				allTime = false
				break
			}
			tCopy := t
			parsed[i] = &tCopy
		}
		if allTime {
			if !hasEmpty {
				nonNull := make([]time.Time, len(values))
				for i, tp := range parsed {
					if tp != nil {
						nonNull[i] = *tp
					}
				}
				return data.NewField(colName, nil, nonNull)
			}
			return data.NewField(colName, nil, parsed)
		}
	}

	// Check numeric column
	nonEmptyCount := 0
	allNumeric := true
	hasEmpty := false
	nums := make([]*float64, len(values))
	for i, v := range values {
		if v == "" {
			hasEmpty = true
			continue
		}
		nonEmptyCount++
		f, err := strconv.ParseFloat(v, 64)
		if err != nil {
			allNumeric = false
			break
		}
		fCopy := f
		nums[i] = &fCopy
	}

	if allNumeric && nonEmptyCount > 0 {
		if !hasEmpty {
			nonNull := make([]float64, len(values))
			for i, fp := range nums {
				nonNull[i] = *fp
			}
			return data.NewField(colName, nil, nonNull)
		}
		return data.NewField(colName, nil, nums)
	}

	return data.NewField(colName, nil, values)
}

func readCSVRecords(body []byte) ([][]string, error) {
	reader := csv.NewReader(bytes.NewReader(body))
	reader.FieldsPerRecord = -1
	var records [][]string
	for {
		rec, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("failed to parse CSV payload: %w", err)
		}
		records = append(records, rec)
	}
	return records, nil
}

func normalizeHeaders(headers []string) []string {
	out := make([]string, len(headers))
	for i, h := range headers {
		out[i] = strings.ToLower(strings.TrimSpace(h))
	}
	return out
}

func findHeader(headers []string, candidates ...string) int {
	for _, c := range candidates {
		for idx, h := range headers {
			if h == c {
				return idx
			}
		}
	}
	return -1
}

func parseFlexibleTime(str string, fallbackMs int64) (time.Time, error) {
	s := strings.TrimSpace(str)
	if s == "" && fallbackMs > 0 {
		return time.UnixMilli(fallbackMs).UTC(), nil
	}
	if s == "" {
		return time.Time{}, fmt.Errorf("empty timestamp")
	}
	if num, err := strconv.ParseInt(s, 10, 64); err == nil {
		if num < 1e12 {
			return time.Unix(num, 0).UTC(), nil
		}
		return time.UnixMilli(num).UTC(), nil
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02 15:04:05", "2006-01-02T15:04:05"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("unrecognized timestamp format %q", s)
}

func withUnit(f *data.Field, unit string) *data.Field {
	if f.Config == nil {
		f.Config = &data.FieldConfig{}
	}
	f.Config.Unit = unit
	return f
}

func metricDisplayName(metric string) string {
	switch metric {
	case "cpu_usage":
		return "CPU Usage"
	case "memory_usage":
		return "Memory Usage"
	case "api_latency":
		return "API Latency (p95)"
	case "error_rate":
		return "Error Rate"
	case "request_throughput":
		return "Request Throughput"
	default:
		return metric
	}
}

func grafanaUnitFor(unit, metric string) string {
	if unit != "" {
		return unit
	}
	switch metric {
	case "cpu_usage", "memory_usage", "error_rate":
		return "percent"
	case "api_latency":
		return "ms"
	case "request_throughput":
		return "reqps"
	default:
		return ""
	}
}
