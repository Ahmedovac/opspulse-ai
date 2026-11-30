import {
  CoreApp,
  DataFrame,
  DataQueryRequest,
  DataQueryResponse,
  DataSourceInstanceSettings,
  FieldType,
  LoadingState,
  ScopedVars,
  toDataFrame,
} from '@grafana/data';
import { DataSourceWithBackend, getTemplateSrv } from '@grafana/runtime';
import { Observable, merge } from 'rxjs';

import { DEFAULT_QUERY, OpsPulseDataSourceOptions, OpsPulseQuery } from './types';

interface WsTelemetryTick {
  type?: string;
  timestampMs?: number;
  timestamp?: string;
  cluster?: Record<string, number>;
  services?: Array<{
    service: string;
    cpu_usage: number;
    memory_usage: number;
    api_latency: number;
    error_rate: number;
    request_throughput: number;
  }>;
}

const METRIC_META: Record<string, { label: string; unit: string }> = {
  cpu_usage: { label: 'CPU Utilization', unit: 'percent' },
  memory_usage: { label: 'Memory Utilization', unit: 'percent' },
  api_latency: { label: 'API Latency (p95)', unit: 'ms' },
  error_rate: { label: 'Error Rate', unit: 'percent' },
  request_throughput: { label: 'Request Throughput', unit: 'reqps' },
};

export class DataSource extends DataSourceWithBackend<OpsPulseQuery, OpsPulseDataSourceOptions> {
  private readonly wsUrl: string;

  constructor(instanceSettings: DataSourceInstanceSettings<OpsPulseDataSourceOptions>) {
    super(instanceSettings);
    this.wsUrl = (instanceSettings.jsonData?.wsUrl || 'ws://localhost:4000/ws/telemetry').trim();
  }

  getDefaultQuery(_: CoreApp): Partial<OpsPulseQuery> {
    return DEFAULT_QUERY;
  }

  applyTemplateVariables(query: OpsPulseQuery, scopedVars: ScopedVars): OpsPulseQuery {
    const templateSrv = getTemplateSrv();
    return {
      ...query,
      service: query.service ? templateSrv.replace(query.service, scopedVars) : 'all',
      metric: query.metric ? templateSrv.replace(query.metric, scopedVars) : 'all',
      customPath: query.customPath ? templateSrv.replace(query.customPath, scopedVars) : undefined,
      queryText: query.queryText ? templateSrv.replace(query.queryText, scopedVars) : undefined,
    };
  }

  filterQuery(query: OpsPulseQuery): boolean {
    if (query.hide) {
      return false;
    }
    if (query.queryMode === 'custom') {
      return Boolean(query.customPath && query.customPath.trim().length > 0);
    }
    return true;
  }

  query(request: DataQueryRequest<OpsPulseQuery>): Observable<DataQueryResponse> {
    const visibleTargets = request.targets.filter((q) => this.filterQuery(q));
    const liveTargets = visibleTargets.filter((q) => q.queryMode === 'live_stream');
    const backendTargets = visibleTargets.filter((q) => q.queryMode !== 'live_stream');

    if (liveTargets.length === 0) {
      return super.query(request);
    }

    const liveObservables = liveTargets.map((target) =>
      this.createLiveStreamObservable(this.applyTemplateVariables(target, request.scopedVars), request)
    );

    if (backendTargets.length === 0) {
      return merge(...liveObservables);
    }

    const backendRequest: DataQueryRequest<OpsPulseQuery> = {
      ...request,
      targets: backendTargets,
    };
    return merge(super.query(backendRequest), ...liveObservables);
  }

  private createLiveStreamObservable(
    query: OpsPulseQuery,
    request: DataQueryRequest<OpsPulseQuery>
  ): Observable<DataQueryResponse> {
    const service = query.service || 'all';
    const metric = query.metric || 'all';
    const intervalMs = Math.max(250, Math.min(10000, Number(query.streamIntervalMs) || 1000));
    const bufferSize = Math.max(10, Math.min(300, Number(query.streamBufferSize) || 60));
    const streamKey = `opspulse-live-${request.panelId ?? 'panel'}-${query.refId}`;

    return new Observable<DataQueryResponse>((subscriber) => {
      if (typeof WebSocket === 'undefined') {
        subscriber.next({
          data: [],
          state: LoadingState.Error,
          key: streamKey,
          errors: [{ message: 'Browser WebSocket API is unavailable in this environment.' }],
        });
        return;
      }

      const buffers = new Map<string, Array<{ timeMs: number; value: number }>>();
      let socket: WebSocket | null = null;
      let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
      let disposed = false;

      const connect = () => {
        if (disposed) {
          return;
        }
        const separator = this.wsUrl.includes('?') ? '&' : '?';
        const url = `${this.wsUrl}${separator}service=${encodeURIComponent(service)}&metric=${encodeURIComponent(metric)}&intervalMs=${intervalMs}`;

        try {
          socket = new WebSocket(url);
        } catch (err) {
          subscriber.next({
            data: [],
            state: LoadingState.Error,
            key: streamKey,
            errors: [{ message: err instanceof Error ? err.message : 'Failed to open WebSocket connection.' }],
          });
          return;
        }

        socket.onmessage = (event: MessageEvent) => {
          if (disposed) {
            return;
          }
          try {
            const payload = JSON.parse(String(event.data)) as WsTelemetryTick;
            if (payload.type !== 'telemetry_tick') {
              return;
            }
            const tsMs = payload.timestampMs ?? (payload.timestamp ? Date.parse(payload.timestamp) : Date.now());
            const metricsToEmit =
              metric === 'all'
                ? Object.keys(METRIC_META)
                : metric
                    .split(',')
                    .map((m) => m.trim())
                    .filter((m) => Boolean(METRIC_META[m]));

            const sourceSvc =
              service !== 'all'
                ? payload.services?.find((s) => s.service === service)
                : undefined;

            const frames: DataFrame[] = [];
            for (const mKey of metricsToEmit) {
              const rawVal = sourceSvc
                ? (sourceSvc as unknown as Record<string, number>)[mKey]
                : payload.cluster?.[mKey];
              if (typeof rawVal !== 'number' || !Number.isFinite(rawVal)) {
                continue;
              }
              const bufKey = `${service}:${mKey}`;
              const list = buffers.get(bufKey) ?? [];
              list.push({ timeMs: tsMs, value: rawVal });
              if (list.length > bufferSize) {
                list.splice(0, list.length - bufferSize);
              }
              buffers.set(bufKey, list);

              const meta = METRIC_META[mKey] ?? { label: mKey, unit: '' };
              const svcLabel = service === 'all' ? 'cluster-all' : service;
              frames.push(
                toDataFrame({
                  refId: query.refId,
                  name: `${svcLabel}:${mKey}`,
                  fields: [
                    {
                      name: 'time',
                      type: FieldType.time,
                      values: list.map((p) => p.timeMs),
                    },
                    {
                      name: mKey,
                      type: FieldType.number,
                      values: list.map((p) => p.value),
                      labels: { service: svcLabel, metric: mKey, transport: 'websocket' },
                      config: {
                        unit: meta.unit,
                        displayNameFromDS: `${meta.label} (${svcLabel} · WS)`,
                      },
                    },
                  ],
                })
              );
            }

            if (frames.length > 0) {
              subscriber.next({
                data: frames,
                state: LoadingState.Streaming,
                key: streamKey,
              });
            }
          } catch {
            // Ignore malformed non-JSON frame
          }
        };

        socket.onerror = () => {
          if (disposed) {
            return;
          }
          subscriber.next({
            data: [],
            state: LoadingState.Error,
            key: streamKey,
            errors: [{ message: `WebSocket stream error connecting to ${this.wsUrl}` }],
          });
        };

        socket.onclose = () => {
          if (disposed) {
            return;
          }
          reconnectTimer = setTimeout(connect, 2500);
        };
      };

      connect();

      return () => {
        disposed = true;
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
        }
        if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
          socket.close();
        }
      };
    });
  }
}
