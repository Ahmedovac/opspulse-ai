import React, { ChangeEvent } from 'react';
import { FieldSet, InlineField, Input, SecretInput, Select } from '@grafana/ui';
import { DataSourcePluginOptionsEditorProps, SelectableValue } from '@grafana/data';
import { DEVELOPER_ATTRIBUTION } from '../constants';
import { DataFormat, OpsPulseDataSourceOptions, OpsPulseSecureJsonData } from '../types';

interface Props extends DataSourcePluginOptionsEditorProps<OpsPulseDataSourceOptions, OpsPulseSecureJsonData> {}

const FORMAT_OPTIONS: Array<SelectableValue<DataFormat>> = [
  { label: 'JSON', value: 'json', description: 'Parse structured JSON REST endpoints' },
  { label: 'CSV', value: 'csv', description: 'Parse RFC 4180 CSV endpoints' },
];

export function ConfigEditor(props: Props) {
  const { onOptionsChange, options } = props;
  const { jsonData, secureJsonFields, secureJsonData } = options;

  const updateJsonData = <K extends keyof OpsPulseDataSourceOptions>(key: K, value: OpsPulseDataSourceOptions[K]) => {
    onOptionsChange({
      ...options,
      jsonData: {
        ...jsonData,
        [key]: value,
      },
    });
  };

  const onAPIKeyChange = (event: ChangeEvent<HTMLInputElement>) => {
    onOptionsChange({
      ...options,
      secureJsonData: {
        ...secureJsonData,
        apiKey: event.target.value,
      },
    });
  };

  const onResetAPIKey = () => {
    onOptionsChange({
      ...options,
      secureJsonFields: {
        ...options.secureJsonFields,
        apiKey: false,
      },
      secureJsonData: {
        ...options.secureJsonData,
        apiKey: '',
      },
    });
  };

  return (
    <>
      <FieldSet label="OpsPulse REST API Connection">
        <InlineField
          label="API Base URL"
          labelWidth={22}
          interactive
          tooltip="Base URL reachable from the Grafana server/container, e.g. http://mock-api:4000"
        >
          <Input
            id="config-editor-base-url"
            onChange={(e: ChangeEvent<HTMLInputElement>) => updateJsonData('baseUrl', e.target.value)}
            value={jsonData.baseUrl ?? ''}
            placeholder="http://mock-api:4000"
            width={44}
          />
        </InlineField>

        <InlineField
          label="WebSocket Stream URL"
          labelWidth={22}
          interactive
          tooltip="Browser-reachable WebSocket endpoint for live_stream queries, e.g. ws://localhost:4000/ws/telemetry"
        >
          <Input
            id="config-editor-ws-url"
            onChange={(e: ChangeEvent<HTMLInputElement>) => updateJsonData('wsUrl', e.target.value)}
            value={jsonData.wsUrl ?? ''}
            placeholder="ws://localhost:4000/ws/telemetry"
            width={44}
          />
        </InlineField>

        <InlineField
          label="API Key"
          labelWidth={22}
          interactive
          tooltip="Stored encrypted in Grafana secureJsonData and sent only from the Go backend"
        >
          <SecretInput
            required
            id="config-editor-api-key"
            isConfigured={Boolean(secureJsonFields?.apiKey)}
            value={secureJsonData?.apiKey ?? ''}
            placeholder="Enter your OpsPulse API key"
            width={44}
            onReset={onResetAPIKey}
            onChange={onAPIKeyChange}
          />
        </InlineField>

        <InlineField
          label="Default Format"
          labelWidth={22}
          interactive
          tooltip="Default wire format used when a query does not override JSON vs CSV"
        >
          {/* eslint-disable-next-line @typescript-eslint/no-deprecated */}
          <Select
            inputId="config-editor-default-format"
            options={FORMAT_OPTIONS}
            value={jsonData.defaultFormat ?? 'json'}
            onChange={(opt) => updateJsonData('defaultFormat', opt.value ?? 'json')}
            width={24}
          />
        </InlineField>

        <InlineField
          label="Timeout (seconds)"
          labelWidth={22}
          interactive
          tooltip="HTTP request timeout in seconds (1 - 120)"
        >
          <Input
            id="config-editor-timeout"
            type="number"
            min={1}
            max={120}
            value={jsonData.timeoutSeconds ?? 15}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              const parsed = parseInt(e.target.value, 10);
              updateJsonData('timeoutSeconds', Number.isFinite(parsed) ? parsed : 15);
            }}
            width={16}
          />
        </InlineField>
      </FieldSet>

      <FieldSet label="OpsPulse AI Gateway">
        <InlineField
          label="AI Gateway URL"
          labelWidth={22}
          interactive
          tooltip="Internal URL of the Node.js AI Gateway reachable from Grafana backend (e.g. http://ai-gateway:4001)"
        >
          <Input
            id="config-editor-ai-gateway-url"
            onChange={(e: ChangeEvent<HTMLInputElement>) => updateJsonData('aiGatewayUrl', e.target.value)}
            value={jsonData.aiGatewayUrl ?? ''}
            placeholder="http://ai-gateway:4001"
            width={44}
          />
        </InlineField>
      </FieldSet>

      <div
        data-testid="datasource-developer-attribution"
        style={{ fontSize: 11, opacity: 0.72, marginTop: 8 }}
      >
        OpsPulse Data Source · {DEVELOPER_ATTRIBUTION}
      </div>
    </>
  );
}
