import { PanelData } from '@grafana/data';
import { getBackendSrv, getDataSourceSrv } from '@grafana/runtime';
import { AiAnalysisResponse } from '../types';

export interface AiAnalyzePayload {
  timeRange: { from: string; to: string };
  thresholds: {
    cpuWarning: number;
    memoryWarning: number;
    errorRateWarning: number;
  };
  kpis: Record<string, number>;
  series: unknown[];
  services: unknown[];
  incidents: unknown[];
  demoFallback?: boolean;
}

export async function resolveOpsPulseDatasourceUid(data: PanelData): Promise<string | null> {
  const targets = data.request?.targets ?? [];
  for (const target of targets) {
    const dsRef = target?.datasource;
    if (dsRef && dsRef.type === 'ahmedovac-opspulse-datasource' && dsRef.uid) {
      return dsRef.uid;
    }
  }

  try {
    const list = getDataSourceSrv().getList();
    const opspulse = list.find((ds) => ds.type === 'ahmedovac-opspulse-datasource');
    if (opspulse?.uid) {
      return opspulse.uid;
    }
  } catch {
    // Running outside full Grafana runtime (e.g. unit tests)
  }

  return null;
}

export async function requestAiAnalysis(
  payload: AiAnalyzePayload,
  data: PanelData,
  overrideGatewayUrl?: string
): Promise<AiAnalysisResponse> {
  const trimmedUrl = (overrideGatewayUrl || '').trim().replace(/\/+$/, '');

  // If user configured an explicit gateway URL override, call it directly
  if (trimmedUrl) {
    return callDirectGateway(`${trimmedUrl}/api/analyze`, payload);
  }

  // Prefer Grafana backend resource proxy so secrets and internal Docker networking stay server-side
  const dsUid = await resolveOpsPulseDatasourceUid(data);
  if (dsUid) {
    try {
      return await getBackendSrv().post<AiAnalysisResponse>(
        `/api/datasources/uid/${encodeURIComponent(dsUid)}/resources/ai/analyze`,
        payload,
        { showErrorAlert: false }
      );
    } catch (err: unknown) {
      throw new Error(extractGrafanaErrorMessage(err));
    }
  }

  // Fallback for panels bound only to non-OpsPulse datasources (e.g. TestData DB)
  return callDirectGateway('http://localhost:4001/api/analyze', payload);
}

async function callDirectGateway(endpoint: string, payload: AiAnalyzePayload): Promise<AiAnalysisResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = (json as { message?: string; error?: string })?.message || `AI Gateway returned HTTP ${res.status}`;
      throw new Error(msg);
    }
    return json as AiAnalysisResponse;
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('AI Gateway analysis request timed out after 35s.');
    }
    throw err instanceof Error ? err : new Error('Failed to reach OpsPulse AI Gateway.');
  } finally {
    clearTimeout(timeout);
  }
}

function extractGrafanaErrorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const maybe = err as { data?: { message?: string; error?: string }; statusText?: string; message?: string };
    if (maybe.data?.message) {
      return maybe.data.message;
    }
    if (maybe.message) {
      return maybe.message;
    }
    if (maybe.statusText) {
      return maybe.statusText;
    }
  }
  return 'Failed to analyze telemetry via OpsPulse AI Gateway.';
}
