import React, { ChangeEvent } from 'react';
import { InlineField, Input, RadioButtonGroup, Select, Stack } from '@grafana/ui';
import { QueryEditorProps, SelectableValue } from '@grafana/data';
import { DEVELOPER_ATTRIBUTION } from '../constants';
import { DataSource } from '../datasource';
import {
  AggregationMode,
  DataFormat,
  OpsPulseDataSourceOptions,
  OpsPulseQuery,
  QueryMode,
  ResultFormat,
  SeverityFilter,
} from '../types';

type Props = QueryEditorProps<DataSource, OpsPulseQuery, OpsPulseDataSourceOptions>;

const QUERY_MODE_OPTIONS: Array<SelectableValue<QueryMode>> = [
  { label: 'Time Series Metrics', value: 'timeseries', description: 'Historical metric observations' },
  { label: 'Live WebSocket Stream', value: 'live_stream', description: 'Real-time streaming telemetry over WebSocket' },
  { label: 'Service Health', value: 'services', description: 'Per-service status and SLA table' },
  { label: 'Incidents Timeline', value: 'incidents', description: 'Active and historical system incidents' },
  { label: 'System Overview', value: 'overview', description: 'Aggregate KPI snapshot and health score' },
  { label: 'Custom Endpoint', value: 'custom', description: 'Query a relative JSON or CSV REST path' },
];

const METRIC_OPTIONS: Array<SelectableValue<string>> = [
  { label: 'All Metrics', value: 'all' },
  { label: 'CPU Utilization (%)', value: 'cpu_usage' },
  { label: 'Memory Utilization (%)', value: 'memory_usage' },
  { label: 'API Latency p95 (ms)', value: 'api_latency' },
  { label: 'Error Rate (%)', value: 'error_rate' },
  { label: 'Request Throughput (req/s)', value: 'request_throughput' },
];

const SERVICE_OPTIONS: Array<SelectableValue<string>> = [
  { label: 'All Services (Cluster)', value: 'all' },
  { label: 'api-gateway', value: 'api-gateway' },
  { label: 'auth-service', value: 'auth-service' },
  { label: 'billing-core', value: 'billing-core' },
  { label: 'telemetry-ingestor', value: 'telemetry-ingestor' },
  { label: 'inference-worker', value: 'inference-worker' },
];

const AGGREGATION_OPTIONS: Array<SelectableValue<AggregationMode>> = [
  { label: 'Raw (None)', value: 'none' },
  { label: 'Moving Average', value: 'moving_avg' },
  { label: 'Exponential Moving Avg (EMA)', value: 'ema' },
  { label: 'Step Delta (Rate of Change)', value: 'delta' },
];

const SEVERITY_OPTIONS: Array<SelectableValue<SeverityFilter>> = [
  { label: 'All Severities', value: 'all' },
  { label: 'Critical', value: 'critical' },
  { label: 'High', value: 'high' },
  { label: 'Medium', value: 'medium' },
  { label: 'Low', value: 'low' },
];

const FORMAT_OPTIONS: Array<{ label: string; value: DataFormat }> = [
  { label: 'JSON', value: 'json' },
  { label: 'CSV', value: 'csv' },
];

const RESULT_FORMAT_OPTIONS: Array<{ label: string; value: ResultFormat }> = [
  { label: 'Time Series', value: 'time_series' },
  { label: 'Table', value: 'table' },
];

export function QueryEditor({ query, onChange, onRunQuery }: Props) {
  const queryMode: QueryMode = query.queryMode ?? 'timeseries';
  const metric = query.metric ?? 'all';
  const service = query.service ?? 'all';
  const format: DataFormat = query.format ?? 'json';
  const resultFormat: ResultFormat = query.resultFormat ?? 'time_series';
  const aggregation: AggregationMode = query.aggregation ?? 'none';
  const smoothingWindow = query.smoothingWindow ?? 5;
  const severity: SeverityFilter = query.severity ?? 'all';
  const streamIntervalMs = query.streamIntervalMs ?? 1000;
  const streamBufferSize = query.streamBufferSize ?? 60;
  const limit = query.limit ?? 50;

  const updateAndRun = (patch: Partial<OpsPulseQuery>) => {
    onChange({ ...query, ...patch });
    onRunQuery();
  };

  return (
    <Stack direction="column" gap={1}>
      <Stack direction="row" gap={1} wrap="wrap">
        <InlineField label="Query Mode" labelWidth={14} tooltip="Select which OpsPulse telemetry resource to query">
          {/* eslint-disable-next-line @typescript-eslint/no-deprecated */}
          <Select
            inputId="query-editor-mode"
            options={QUERY_MODE_OPTIONS}
            value={queryMode}
            onChange={(opt) => updateAndRun({ queryMode: opt.value ?? 'timeseries' })}
            width={26}
          />
        </InlineField>

        {(queryMode === 'timeseries' || queryMode === 'live_stream') && (
          <InlineField label="Metric" labelWidth={10} tooltip="Select one metric or All Metrics">
            {/* eslint-disable-next-line @typescript-eslint/no-deprecated */}
            <Select
              inputId="query-editor-metric"
              options={METRIC_OPTIONS}
              value={metric}
              allowCustomValue
              onChange={(opt) => updateAndRun({ metric: opt.value ?? 'all' })}
              width={26}
            />
          </InlineField>
        )}

        {queryMode !== 'custom' && (
          <InlineField label="Service" labelWidth={10} tooltip="Filter by service name or Grafana template variable">
            {/* eslint-disable-next-line @typescript-eslint/no-deprecated */}
            <Select
              inputId="query-editor-service"
              options={SERVICE_OPTIONS}
              value={service}
              allowCustomValue
              onChange={(opt) => updateAndRun({ service: opt.value ?? 'all' })}
              width={24}
            />
          </InlineField>
        )}
      </Stack>

      <Stack direction="row" gap={1} wrap="wrap">
        {queryMode !== 'live_stream' && (
          <InlineField label="Wire Format" labelWidth={14} tooltip="Fetch telemetry from JSON or CSV REST endpoint">
            <RadioButtonGroup
              options={FORMAT_OPTIONS}
              value={format}
              onChange={(val) => updateAndRun({ format: val })}
            />
          </InlineField>
        )}

        {queryMode === 'timeseries' && (
          <>
            <InlineField label="Frame Format" labelWidth={14} tooltip="Return Grafana Time Series frames or a Table frame">
              <RadioButtonGroup
                options={RESULT_FORMAT_OPTIONS}
                value={resultFormat}
                onChange={(val) => updateAndRun({ resultFormat: val })}
              />
            </InlineField>

            <InlineField label="Aggregation" labelWidth={13} tooltip="Server-side smoothing or rate-of-change transform">
              {/* eslint-disable-next-line @typescript-eslint/no-deprecated */}
              <Select
                inputId="query-editor-aggregation"
                options={AGGREGATION_OPTIONS}
                value={aggregation}
                onChange={(opt) => updateAndRun({ aggregation: opt.value ?? 'none' })}
                width={24}
              />
            </InlineField>

            {(aggregation === 'moving_avg' || aggregation === 'ema') && (
              <InlineField label="Window" labelWidth={10} tooltip="Rolling window length (2 - 20)">
                <Input
                  id="query-editor-window"
                  type="number"
                  min={2}
                  max={20}
                  value={smoothingWindow}
                  width={8}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    const parsed = parseInt(e.target.value, 10);
                    onChange({ ...query, smoothingWindow: Number.isFinite(parsed) ? parsed : 5 });
                  }}
                  onBlur={() => onRunQuery()}
                />
              </InlineField>
            )}
          </>
        )}

        {queryMode === 'live_stream' && (
          <>
            <InlineField label="Tick Interval (ms)" labelWidth={18} tooltip="WebSocket push interval (250 - 10000 ms)">
              <Input
                id="query-editor-stream-interval"
                type="number"
                min={250}
                max={10000}
                step={250}
                value={streamIntervalMs}
                width={10}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  const parsed = parseInt(e.target.value, 10);
                  onChange({ ...query, streamIntervalMs: Number.isFinite(parsed) ? parsed : 1000 });
                }}
                onBlur={() => onRunQuery()}
              />
            </InlineField>

            <InlineField label="Buffer Points" labelWidth={14} tooltip="Rolling ring buffer capacity per series">
              <Input
                id="query-editor-stream-buffer"
                type="number"
                min={10}
                max={300}
                value={streamBufferSize}
                width={10}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  const parsed = parseInt(e.target.value, 10);
                  onChange({ ...query, streamBufferSize: Number.isFinite(parsed) ? parsed : 60 });
                }}
                onBlur={() => onRunQuery()}
              />
            </InlineField>
          </>
        )}

        {queryMode === 'incidents' && (
          <>
            <InlineField label="Severity" labelWidth={10} tooltip="Filter incidents by severity">
              {/* eslint-disable-next-line @typescript-eslint/no-deprecated */}
              <Select
                inputId="query-editor-severity"
                options={SEVERITY_OPTIONS}
                value={severity}
                onChange={(opt) => updateAndRun({ severity: opt.value ?? 'all' })}
                width={18}
              />
            </InlineField>

            <InlineField label="Max Rows" labelWidth={12} tooltip="Maximum number of incident records to retrieve">
              <Input
                id="query-editor-limit"
                type="number"
                min={1}
                max={200}
                value={limit}
                width={10}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  const parsed = parseInt(e.target.value, 10);
                  onChange({ ...query, limit: Number.isFinite(parsed) ? parsed : 50 });
                }}
                onBlur={() => onRunQuery()}
              />
            </InlineField>
          </>
        )}

        {queryMode === 'custom' && (
          <InlineField label="Endpoint Path" labelWidth={14} tooltip="Relative API path starting with /">
            <Input
              id="query-editor-custom-path"
              value={query.customPath ?? ''}
              placeholder="/api/v1/timeseries.csv?metric=cpu_usage"
              width={40}
              onChange={(e: ChangeEvent<HTMLInputElement>) => onChange({ ...query, customPath: e.target.value })}
              onBlur={() => onRunQuery()}
            />
          </InlineField>
        )}
      </Stack>

      <div style={{ fontSize: 11, opacity: 0.65 }}>{DEVELOPER_ATTRIBUTION}</div>
    </Stack>
  );
}
