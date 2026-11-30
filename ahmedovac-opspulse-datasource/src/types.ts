import { DataSourceJsonData } from '@grafana/data';
import { DataQuery } from '@grafana/schema';

export type QueryMode = 'timeseries' | 'services' | 'incidents' | 'overview' | 'live_stream' | 'custom';
export type MetricOption =
  | 'all'
  | 'cpu_usage'
  | 'memory_usage'
  | 'api_latency'
  | 'error_rate'
  | 'request_throughput';
export type DataFormat = 'json' | 'csv';
export type ResultFormat = 'time_series' | 'table';
export type AggregationMode = 'none' | 'moving_avg' | 'ema' | 'delta';
export type SeverityFilter = 'all' | 'critical' | 'high' | 'medium' | 'low';

export interface OpsPulseQuery extends DataQuery {
  queryMode?: QueryMode;
  metric?: MetricOption | string;
  service?: string;
  format?: DataFormat;
  resultFormat?: ResultFormat;
  aggregation?: AggregationMode;
  smoothingWindow?: number;
  severity?: SeverityFilter;
  streamIntervalMs?: number;
  streamBufferSize?: number;
  customPath?: string;
  limit?: number;
  queryText?: string;
}

export const DEFAULT_QUERY: Partial<OpsPulseQuery> = {
  queryMode: 'timeseries',
  metric: 'all',
  service: 'all',
  format: 'json',
  resultFormat: 'time_series',
  aggregation: 'none',
  smoothingWindow: 5,
  severity: 'all',
  streamIntervalMs: 1000,
  streamBufferSize: 60,
  limit: 50,
};

/**
 * Non-sensitive options configured for each OpsPulse DataSource instance.
 */
export interface OpsPulseDataSourceOptions extends DataSourceJsonData {
  baseUrl?: string;
  wsUrl?: string;
  aiGatewayUrl?: string;
  timeoutSeconds?: number;
  defaultFormat?: DataFormat;
  path?: string;
}

/**
 * Secrets stored encrypted by Grafana backend and never returned to the browser.
 */
export interface OpsPulseSecureJsonData {
  apiKey?: string;
}

export type MyQuery = OpsPulseQuery;
export type MyDataSourceOptions = OpsPulseDataSourceOptions;
export type MySecureJsonData = OpsPulseSecureJsonData;
