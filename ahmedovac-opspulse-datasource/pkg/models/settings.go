package models

import (
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"strings"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
)

const (
	DefaultBaseURL        = "http://mock-api:4000"
	DefaultWSURL          = "ws://localhost:4000/ws/telemetry"
	DefaultAIGatewayURL   = "http://ai-gateway:4001"
	DefaultTimeoutSeconds = 15
	MaxTimeoutSeconds     = 120
	DefaultFormatJSON     = "json"
)

type PluginSettings struct {
	BaseURL        string                `json:"baseUrl"`
	WSURL          string                `json:"wsUrl"`
	Path           string                `json:"path"`
	AIGatewayURL   string                `json:"aiGatewayUrl"`
	TimeoutSeconds int                   `json:"timeoutSeconds"`
	DefaultFormat  string                `json:"defaultFormat"`
	Secrets        *SecretPluginSettings `json:"-"`
}

type SecretPluginSettings struct {
	ApiKey string `json:"apiKey"`
}

func LoadPluginSettings(source backend.DataSourceInstanceSettings) (*PluginSettings, error) {
	settings := PluginSettings{}
	if len(source.JSONData) > 0 {
		if err := json.Unmarshal(source.JSONData, &settings); err != nil {
			return nil, fmt.Errorf("could not unmarshal PluginSettings json: %w", err)
		}
	}

	settings.BaseURL = strings.TrimRight(strings.TrimSpace(settings.BaseURL), "/")
	if settings.BaseURL == "" {
		if envURL := strings.TrimSpace(os.Getenv("OPSPULSE_API_BASE_URL")); envURL != "" {
			settings.BaseURL = strings.TrimRight(envURL, "/")
		} else {
			settings.BaseURL = DefaultBaseURL
		}
	}

	settings.AIGatewayURL = strings.TrimRight(strings.TrimSpace(settings.AIGatewayURL), "/")
	if settings.AIGatewayURL == "" {
		if envGW := strings.TrimSpace(os.Getenv("OPSPULSE_AI_GATEWAY_URL")); envGW != "" {
			settings.AIGatewayURL = strings.TrimRight(envGW, "/")
		} else {
			settings.AIGatewayURL = DefaultAIGatewayURL
		}
	}

	settings.WSURL = strings.TrimRight(strings.TrimSpace(settings.WSURL), "/")
	if settings.WSURL == "" {
		settings.WSURL = DefaultWSURL
	}

	if settings.TimeoutSeconds <= 0 {
		settings.TimeoutSeconds = DefaultTimeoutSeconds
	} else if settings.TimeoutSeconds > MaxTimeoutSeconds {
		settings.TimeoutSeconds = MaxTimeoutSeconds
	}

	settings.DefaultFormat = strings.ToLower(strings.TrimSpace(settings.DefaultFormat))
	if settings.DefaultFormat != "csv" {
		settings.DefaultFormat = DefaultFormatJSON
	}

	settings.Secrets = loadSecretPluginSettings(source.DecryptedSecureJSONData)
	return &settings, nil
}

func (s *PluginSettings) Validate() error {
	parsed, err := url.ParseRequestURI(s.BaseURL)
	if err != nil {
		return fmt.Errorf("invalid API Base URL %q: %w", s.BaseURL, err)
	}
	if (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return fmt.Errorf("invalid API Base URL %q: scheme must be http or https with a host", s.BaseURL)
	}
	if s.AIGatewayURL != "" {
		gwParsed, gwErr := url.ParseRequestURI(s.AIGatewayURL)
		if gwErr != nil || (gwParsed.Scheme != "http" && gwParsed.Scheme != "https") || gwParsed.Host == "" {
			return fmt.Errorf("invalid AI Gateway URL %q", s.AIGatewayURL)
		}
	}
	return nil
}

func loadSecretPluginSettings(source map[string]string) *SecretPluginSettings {
	if source == nil {
		return &SecretPluginSettings{}
	}
	return &SecretPluginSettings{
		ApiKey: strings.TrimSpace(source["apiKey"]),
	}
}
