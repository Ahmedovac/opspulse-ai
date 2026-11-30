package plugin

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const maxResponseBytes = 10 << 20 // 10 MiB safety cap

type apiClient struct {
	httpClient *http.Client
	baseURL    string
	apiKey     string
	timeout    time.Duration
}

type apiErrorResponse struct {
	Error   string `json:"error"`
	Message string `json:"message"`
}

func newAPIClient(baseURL, apiKey string, timeout time.Duration) *apiClient {
	if timeout <= 0 {
		timeout = 15 * time.Second
	}
	return &apiClient{
		httpClient: &http.Client{
			Timeout: timeout,
		},
		baseURL: strings.TrimRight(baseURL, "/"),
		apiKey:  apiKey,
		timeout: timeout,
	}
}

func (c *apiClient) get(ctx context.Context, pathWithQuery string, accept string) ([]byte, string, int, error) {
	fullURL, err := buildTargetURL(c.baseURL, pathWithQuery)
	if err != nil {
		return nil, "", 0, err
	}

	reqCtx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, fullURL, nil)
	if err != nil {
		return nil, "", 0, fmt.Errorf("failed to create HTTP request: %w", err)
	}

	req.Header.Set("User-Agent", "ahmedovac-opspulse-datasource/1.0")
	if accept != "" {
		req.Header.Set("Accept", accept)
	}
	if c.apiKey != "" {
		req.Header.Set("X-API-Key", c.apiKey)
		req.Header.Set("Authorization", "Bearer "+c.apiKey)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, "", 0, formatTransportError(fullURL, c.timeout, err)
	}
	defer func() { _ = resp.Body.Close() }()

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	if err != nil {
		return nil, "", resp.StatusCode, fmt.Errorf("failed reading response body from %s: %w", fullURL, err)
	}

	contentType := resp.Header.Get("Content-Type")
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, contentType, resp.StatusCode, formatHTTPError(fullURL, resp.StatusCode, body)
	}

	return body, contentType, resp.StatusCode, nil
}

func (c *apiClient) postJSON(ctx context.Context, fullEndpoint string, payload []byte, timeout time.Duration) ([]byte, string, int, error) {
	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, fullEndpoint, bytes.NewReader(payload))
	if err != nil {
		return nil, "", 0, fmt.Errorf("failed to create proxy request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "ahmedovac-opspulse-datasource/1.0")

	client := &http.Client{Timeout: timeout}
	resp, err := client.Do(req)
	if err != nil {
		return nil, "", 0, formatTransportError(fullEndpoint, timeout, err)
	}
	defer func() { _ = resp.Body.Close() }()

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	if err != nil {
		return nil, "", resp.StatusCode, fmt.Errorf("failed reading gateway response: %w", err)
	}

	return body, resp.Header.Get("Content-Type"), resp.StatusCode, nil
}

func buildTargetURL(baseURL, pathWithQuery string) (string, error) {
	if !strings.HasPrefix(pathWithQuery, "/") {
		return "", fmt.Errorf("endpoint path must start with '/': got %q", pathWithQuery)
	}
	base, err := url.Parse(baseURL)
	if err != nil {
		return "", fmt.Errorf("invalid base URL %q: %w", baseURL, err)
	}
	rel, err := url.Parse(pathWithQuery)
	if err != nil {
		return "", fmt.Errorf("invalid endpoint path %q: %w", pathWithQuery, err)
	}
	if rel.Scheme != "" || rel.Host != "" {
		return "", fmt.Errorf("endpoint path must be relative, got %q", pathWithQuery)
	}
	resolved := base.ResolveReference(rel)
	return resolved.String(), nil
}

func formatTransportError(targetURL string, timeout time.Duration, err error) error {
	if errors.Is(err, context.DeadlineExceeded) {
		return fmt.Errorf("request to %s timed out after %s", targetURL, timeout)
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return fmt.Errorf("request to %s timed out after %s", targetURL, timeout)
	}
	return fmt.Errorf("unable to reach OpsPulse service at %s: %w", targetURL, err)
}

func formatHTTPError(targetURL string, status int, body []byte) error {
	var parsed apiErrorResponse
	msg := ""
	if err := json.Unmarshal(body, &parsed); err == nil {
		if parsed.Message != "" {
			msg = parsed.Message
		} else if parsed.Error != "" {
			msg = parsed.Error
		}
	}
	if msg == "" {
		trimmed := strings.TrimSpace(string(body))
		if len(trimmed) > 200 {
			trimmed = trimmed[:200] + "..."
		}
		msg = trimmed
	}

	switch status {
	case http.StatusUnauthorized, http.StatusForbidden:
		return fmt.Errorf("authentication failed (HTTP %d): check the API key in OpsPulse data source settings (%s)", status, msg)
	case http.StatusNotFound:
		return fmt.Errorf("OpsPulse API endpoint not found (HTTP 404) at %s", targetURL)
	default:
		if msg != "" {
			return fmt.Errorf("OpsPulse API returned HTTP %d: %s", status, msg)
		}
		return fmt.Errorf("OpsPulse API returned HTTP %d", status)
	}
}
