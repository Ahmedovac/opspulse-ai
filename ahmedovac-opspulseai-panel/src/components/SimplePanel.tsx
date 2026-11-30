import React, { useCallback, useMemo, useState } from 'react';
import { LoadingState, PanelProps } from '@grafana/data';
import { PanelDataErrorView } from '@grafana/runtime';
import { useTheme2 } from '@grafana/ui';
import { DEVELOPER_ATTRIBUTION } from '../constants';
import { AiAnalysisResponse, OpsPulsePanelOptions } from '../types';
import { requestAiAnalysis } from '../utils/aiClient';
import { runClientSideAiAnalysis } from '../utils/clientAiEngine';
import { buildAiPayload, extractTelemetryFromData } from '../utils/dataframe';
import { AiAnalysisPanel } from './AiAnalysisPanel';
import { IncidentTimeline } from './IncidentTimeline';
import { KpiGrid } from './KpiGrid';
import { OverviewHeader } from './OverviewHeader';
import { PerformanceChart } from './PerformanceChart';
import { ServiceHealthGrid } from './ServiceHealthGrid';
import { getPanelStyles } from './styles';

interface Props extends PanelProps<OpsPulsePanelOptions> {}

export const SimplePanel: React.FC<Props> = ({
  options,
  data,
  width,
  height,
  fieldConfig,
  id,
}) => {
  const theme = useTheme2();

  const resolvedOptions: OpsPulsePanelOptions = useMemo(
    () => ({
      accentColor: options.accentColor || '#38bdf8',
      cpuWarningThreshold: options.cpuWarningThreshold ?? 75,
      memoryWarningThreshold: options.memoryWarningThreshold ?? 80,
      errorRateThreshold: options.errorRateThreshold ?? 2.0,
      showOverview: options.showOverview ?? true,
      showKpis: options.showKpis ?? true,
      showChart: options.showChart ?? true,
      showServices: options.showServices ?? true,
      showIncidents: options.showIncidents ?? true,
      showAiAnalysis: options.showAiAnalysis ?? true,
      chartDisplayMode: options.chartDisplayMode || 'area',
      aiGatewayUrl: options.aiGatewayUrl ?? '',
      anomalySensitivity: options.anomalySensitivity ?? 2.5,
      forecastHorizon: options.forecastHorizon ?? 6,
      showAnomalyMarkers: options.showAnomalyMarkers ?? true,
      showForecastOverlay: options.showForecastOverlay ?? true,
    }),
    [options]
  );

  const styles = useMemo(
    () => getPanelStyles(theme, resolvedOptions.accentColor),
    [theme, resolvedOptions.accentColor]
  );

  const telemetry = useMemo(
    () => extractTelemetryFromData(data, resolvedOptions),
    [data, resolvedOptions]
  );

  const clientAiReport = useMemo(
    () => (telemetry.hasAnyData ? runClientSideAiAnalysis(telemetry, resolvedOptions) : null),
    [telemetry, resolvedOptions]
  );

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiAnalysisResponse | null>(null);

  const handleAnalyze = useCallback(
    async (demoFallback = false) => {
      setAiLoading(true);
      setAiError(null);
      try {
        const payload = buildAiPayload(telemetry, resolvedOptions);
        const response = await requestAiAnalysis(
          demoFallback ? { ...payload, demoFallback: true } : payload,
          data,
          resolvedOptions.aiGatewayUrl
        );
        setAiResult(response);
      } catch (err: unknown) {
        setAiError(err instanceof Error ? err.message : 'Unexpected error calling OpsPulse AI Gateway.');
      } finally {
        setAiLoading(false);
      }
    },
    [telemetry, resolvedOptions, data]
  );

  const isLoading = data.state === LoadingState.Loading;
  const hasErrors = data.state === LoadingState.Error || (data.errors && data.errors.length > 0);

  if (hasErrors && !telemetry.hasAnyData) {
    return <PanelDataErrorView fieldConfig={fieldConfig} panelId={id} data={data} />;
  }

  if (isLoading && !telemetry.hasAnyData) {
    return (
      <div
        className={styles.root}
        style={{ width, height, justifyContent: 'space-between' }}
        data-testid="opspulse-loading-state"
      >
        <div className={styles.emptyBox} role="status" aria-live="polite">
          Loading real-time infrastructure telemetry from OpsPulse DataFrames…
        </div>
        <div className={styles.footer}>
          <span>OpsPulse AI Panel</span>
          <span data-testid="developer-attribution">{DEVELOPER_ATTRIBUTION}</span>
        </div>
      </div>
    );
  }

  if (data.series.length === 0 || !telemetry.hasAnyData) {
    return <PanelDataErrorView fieldConfig={fieldConfig} panelId={id} data={data} />;
  }

  return (
    <div
      className={styles.root}
      style={{ width, height }}
      data-testid="opspulse-panel-root"
    >
      {hasErrors && (
        <div
          role="alert"
          style={{
            background: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(239, 68, 68, 0.45)',
            borderRadius: 8,
            padding: '8px 12px',
            fontSize: 12,
            color: '#fecaca',
          }}
        >
          Partial query error: {data.errors?.map((e) => e.message).filter(Boolean).join('; ') || 'Check query inspector.'}
        </div>
      )}

      {resolvedOptions.showOverview && (
        <OverviewHeader
          overview={telemetry.overview}
          timeRange={telemetry.timeRange}
          styles={styles}
          isLoading={isLoading}
        />
      )}

      {resolvedOptions.showKpis && (
        <KpiGrid
          kpis={telemetry.kpis}
          accentColor={resolvedOptions.accentColor}
          styles={styles}
        />
      )}

      {resolvedOptions.showChart && (
        <PerformanceChart
          series={telemetry.series}
          displayMode={resolvedOptions.chartDisplayMode}
          options={resolvedOptions}
          anomalies={clientAiReport?.anomalies}
          forecasts={clientAiReport?.forecasts}
          styles={styles}
        />
      )}

      {(resolvedOptions.showServices || resolvedOptions.showIncidents) && (
        <div className={styles.twoColGrid}>
          {resolvedOptions.showServices && (
            <ServiceHealthGrid services={telemetry.services} styles={styles} />
          )}
          {resolvedOptions.showIncidents && (
            <IncidentTimeline incidents={telemetry.incidents} styles={styles} />
          )}
        </div>
      )}

      {resolvedOptions.showAiAnalysis && (
        <AiAnalysisPanel
          loading={aiLoading}
          error={aiError}
          result={aiResult}
          clientAiReport={clientAiReport}
          hasTelemetry={telemetry.hasAnyData}
          onAnalyze={() => handleAnalyze(false)}
          onAnalyzeFallback={() => handleAnalyze(true)}
          styles={styles}
        />
      )}

      <footer className={styles.footer}>
        <span>OpsPulse AI · Real-Time Infrastructure & Incident Intelligence</span>
        <span data-testid="developer-attribution">{DEVELOPER_ATTRIBUTION}</span>
      </footer>
    </div>
  );
};

export const OpsPulsePanel = SimplePanel;
