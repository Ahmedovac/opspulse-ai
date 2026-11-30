import React, { useState } from 'react';
import { AiAnalysisResponse } from '../types';
import { ClientAiAnalysisReport } from '../utils/clientAiEngine';
import { statusColors } from './styles';

interface AiAnalysisPanelProps {
  loading: boolean;
  error: string | null;
  result: AiAnalysisResponse | null;
  clientAiReport?: ClientAiAnalysisReport | null;
  hasTelemetry: boolean;
  onAnalyze: () => void;
  onAnalyzeFallback?: () => void;
  styles: ReturnType<typeof import('./styles').getPanelStyles>;
}

export const AiAnalysisPanel: React.FC<AiAnalysisPanelProps> = ({
  loading,
  error,
  result,
  clientAiReport = null,
  hasTelemetry,
  onAnalyze,
  onAnalyzeFallback,
  styles,
}) => {
  const [viewMode, setViewMode] = useState<'hybrid' | 'client'>('hybrid');
  const analysis = result?.analysis;
  const meta = result?.meta;
  const isFallback = Boolean(meta?.fallbackUsed || meta?.isRealLlm === false);
  const sevPalette = statusColors(analysis?.severity ?? 'normal');
  const clientSevPalette = statusColors(clientAiReport?.asAiResponse.analysis.severity ?? 'normal');

  return (
    <section className={styles.card} aria-label="AI Incident Intelligence" data-testid="opspulse-ai-section">
      <div className={styles.sectionTitleRow}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h3 className={styles.sectionTitle}>
            <span className={styles.accentDot} /> AI Incident Intelligence ({isFallback ? 'Local Fallback' : 'Client JS + OpenRouter'})
          </h3>
          {meta && (
            <span
              className={styles.pill}
              data-testid="ai-mode-badge"
              style={{
                background: isFallback ? 'rgba(245, 158, 11, 0.16)' : 'rgba(56, 189, 248, 0.14)',
                color: isFallback ? '#fcd34d' : '#7dd3fc',
                border: isFallback
                  ? '1px solid rgba(245, 158, 11, 0.45)'
                  : '1px solid rgba(56, 189, 248, 0.35)',
              }}
            >
              {isFallback ? 'LOCAL FALLBACK (Non-LLM)' : meta.freeOnly ? 'OPENROUTER FREE LLM' : 'OPENROUTER LLM'} ·{' '}
              {meta.provider} · {meta.model} ({meta.latencyMs}ms)
            </span>
          )}
          {clientAiReport && (
            <span
              className={styles.pill}
              data-testid="client-ai-badge"
              style={{
                background: 'rgba(167, 139, 250, 0.16)',
                color: '#ddd6fe',
                border: '1px solid rgba(167, 139, 250, 0.4)',
              }}
            >
              CLIENT-SIDE CAUSAL-PULSE AI · {clientAiReport.computeMs}ms · Risk {clientAiReport.compositeRiskScore}/100
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className={`${styles.chipButton} ${viewMode === 'hybrid' ? styles.chipButtonActive : ''}`}
            onClick={() => setViewMode('hybrid')}
            data-testid="ai-tab-hybrid"
          >
            Hybrid Overview
          </button>
          <button
            type="button"
            className={`${styles.chipButton} ${viewMode === 'client' ? styles.chipButtonActive : ''}`}
            onClick={() => setViewMode('client')}
            data-testid="ai-tab-client"
          >
            Client-Side ML Details ({clientAiReport?.anomalies.length ?? 0})
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={onAnalyze}
            disabled={loading || !hasTelemetry}
            data-testid="analyze-ai-button"
          >
            {loading ? 'Analyzing Telemetry…' : result ? 'Re-run AI Analysis' : 'Analyze with OpsPulse AI'}
          </button>
        </div>
      </div>

      {!hasTelemetry && (
        <div className={styles.emptyBox}>
          Waiting for measured Grafana telemetry before AI analysis can run.
        </div>
      )}

      {error && (
        <div
          role="alert"
          data-testid="ai-error-banner"
          style={{
            background: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(239, 68, 68, 0.45)',
            borderRadius: 8,
            padding: '10px 14px',
            fontSize: 12,
            color: '#fecaca',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          <div>
            <strong>AI Gateway Diagnostic:</strong> {error}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {hasTelemetry && onAnalyzeFallback && (
              <button
                type="button"
                className={styles.chipButton}
                onClick={onAnalyzeFallback}
                disabled={loading}
                data-testid="analyze-fallback-button"
              >
                Run Local Fallback Demo (Non-LLM)
              </button>
            )}
            <button type="button" className={styles.chipButton} onClick={onAnalyze} disabled={loading}>
              Retry
            </button>
          </div>
        </div>
      )}

      {isFallback && analysis && !loading && (
        <div
          role="note"
          data-testid="ai-fallback-banner"
          style={{
            background: 'rgba(245, 158, 11, 0.14)',
            border: '1px solid rgba(245, 158, 11, 0.45)',
            borderRadius: 8,
            padding: '10px 14px',
            fontSize: 12,
            color: '#fde68a',
            marginBottom: 12,
          }}
        >
          <strong>Non-LLM Demonstration Mode:</strong>{' '}
          {meta?.notice ||
            'Deterministic local statistical fallback is active because OPENROUTER_API_KEY is not configured. This is NOT genuine LLM inference.'}
        </div>
      )}

      {/* Always-available Client-Side In-Browser AI Summary Strip */}
      {hasTelemetry && clientAiReport && (
        <div
          data-testid="client-ai-summary"
          style={{
            background: 'rgba(167, 139, 250, 0.08)',
            border: '1px solid rgba(167, 139, 250, 0.28)',
            borderRadius: 8,
            padding: '10px 14px',
            marginBottom: 12,
            fontSize: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
            <strong style={{ color: '#ddd6fe' }}>
              Live In-Browser AI (MAD+EWMA · CUSUM · Granger Lead-Lag · Holt Forecast)
            </strong>
            <span
              className={styles.pill}
              style={{
                background: clientSevPalette.bg,
                color: clientSevPalette.text,
                border: `1px solid ${clientSevPalette.border}`,
              }}
            >
              Anomalies: {clientAiReport.anomalies.length} · Shifts: {clientAiReport.changepoints.length} · Causal Links:{' '}
              {clientAiReport.causalEdges.length}
            </span>
          </div>
          <div style={{ opacity: 0.9, lineHeight: 1.45 }}>
            {clientAiReport.asAiResponse.analysis.incidentSummary}
          </div>

          {viewMode === 'client' && (
            <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
              <div style={{ background: 'rgba(11, 16, 24, 0.45)', borderRadius: 6, padding: 10 }}>
                <div style={{ fontWeight: 700, marginBottom: 6, color: '#fcd34d' }}>Top Ensemble Anomalies</div>
                {clientAiReport.anomalies.length === 0 ? (
                  <div style={{ opacity: 0.7 }}>No statistical anomalies detected at current sensitivity.</div>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: 16 }}>
                    {clientAiReport.anomalies.slice(0, 4).map((a, idx) => (
                      <li key={idx}>
                        <strong>{a.seriesName}</strong>: {a.value.toFixed(2)}
                        {a.unit} (Z={a.modifiedZScore}, {a.methods.join('+')})
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div style={{ background: 'rgba(11, 16, 24, 0.45)', borderRadius: 6, padding: 10 }}>
                <div style={{ fontWeight: 700, marginBottom: 6, color: '#7dd3fc' }}>Causal Lead-Lag Edges (Granger)</div>
                {clientAiReport.causalEdges.length === 0 ? (
                  <div style={{ opacity: 0.7 }}>Need multiple correlated time series with ≥10 points.</div>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: 16 }}>
                    {clientAiReport.causalEdges.slice(0, 4).map((edge, idx) => (
                      <li key={idx}>
                        <strong>{edge.sourceSeries}</strong> → {edge.targetSeries} (lag {edge.optimalLag}, r={edge.correlation}, ΔR²={edge.deltaR2})
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div style={{ background: 'rgba(11, 16, 24, 0.45)', borderRadius: 6, padding: 10 }}>
                <div style={{ fontWeight: 700, marginBottom: 6, color: '#c4b5fd' }}>Holt Forecasts & SLA ETA</div>
                {clientAiReport.forecasts.length === 0 ? (
                  <div style={{ opacity: 0.7 }}>Insufficient points for Holt trend projection.</div>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: 16 }}>
                    {clientAiReport.forecasts.slice(0, 4).map((fc, idx) => (
                      <li key={idx}>
                        <strong>{fc.seriesName}</strong>: next{' '}
                        {fc.points[fc.points.length - 1]?.point.toFixed(1)}
                        {fc.unit}{' '}
                        {fc.slaBreachEtaMinutes !== null
                          ? `(Breach ETA: ${fc.slaBreachEtaMinutes === 0 ? 'NOW' : `${fc.slaBreachEtaMinutes}m`})`
                          : `(RMSE ${fc.rmse})`}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {hasTelemetry && !loading && !error && !analysis && viewMode === 'hybrid' && (
        <div className={styles.emptyBox}>
          Live Client-Side AI results are shown above. Click <strong>Analyze with OpsPulse AI</strong> to also
          synthesize the measured DataFrame snapshot via the server-side OpenRouter LLM Gateway.
        </div>
      )}

      {loading && (
        <div className={styles.emptyBox} role="status" aria-live="polite">
          Sending measured Grafana metrics, services, and incidents to the AI Gateway…
        </div>
      )}

      {analysis && !loading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="ai-analysis-results">
          {/* Summary & Risk Assessment */}
          <div
            style={{
              background: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(148, 163, 184, 0.18)',
              borderRadius: 8,
              padding: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
              <strong style={{ fontSize: 13 }}>Incident Summary</strong>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span
                  className={styles.pill}
                  style={{
                    background: sevPalette.bg,
                    color: sevPalette.text,
                    border: `1px solid ${sevPalette.border}`,
                  }}
                >
                  Severity: {analysis.severity}
                </span>
                <span className={styles.pill} style={{ background: 'rgba(148,163,184,0.14)', color: '#e2e8f0' }}>
                  Risk: {analysis.riskAssessment.overallRisk} · Trend: {analysis.riskAssessment.trend}
                </span>
              </div>
            </div>
            <p style={{ margin: '0 0 8px 0', fontSize: 13, lineHeight: 1.5 }}>{analysis.incidentSummary}</p>
            <div style={{ fontSize: 11, opacity: 0.78, display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <span>Impact Scope: {analysis.riskAssessment.impactScope}</span>
              <span>Data Completeness: {analysis.riskAssessment.dataCompleteness}</span>
            </div>
          </div>

          <div className={styles.twoColGrid}>
            {/* Measured Findings */}
            <div
              style={{
                border: '1px solid rgba(34, 197, 94, 0.25)',
                background: 'rgba(34, 197, 94, 0.04)',
                borderRadius: 8,
                padding: 12,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, color: '#86efac', marginBottom: 8 }}>
                Measured Observations (From Telemetry)
              </div>
              {analysis.measuredFindings.length === 0 ? (
                <div style={{ fontSize: 12, opacity: 0.7 }}>No explicit metric findings returned.</div>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.5 }}>
                  {analysis.measuredFindings.map((item, idx) => (
                    <li key={idx} style={{ marginBottom: 6 }}>
                      <strong>{item.metric}</strong>: {item.observation}{' '}
                      {item.thresholdBreached && (
                        <span style={{ color: '#fcd34d', fontWeight: 600 }}>[Threshold Breached]</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Possible Root Causes (Explicitly Unconfirmed Hypotheses) */}
            <div
              style={{
                border: '1px solid rgba(245, 158, 11, 0.28)',
                background: 'rgba(245, 158, 11, 0.04)',
                borderRadius: 8,
                padding: 12,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, color: '#fcd34d', marginBottom: 8 }}>
                Possible Root Causes (Hypotheses)
              </div>
              {analysis.possibleRootCauses.length === 0 ? (
                <div style={{ fontSize: 12, opacity: 0.7 }}>No root-cause hypotheses flagged.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {analysis.possibleRootCauses.map((rc, idx) => (
                    <div key={idx} style={{ fontSize: 12, lineHeight: 1.45 }}>
                      <div style={{ fontWeight: 600 }}>
                        {rc.hypothesis}{' '}
                        <span style={{ fontSize: 11, opacity: 0.75 }}>
                          ({rc.confirmed ? 'confirmed' : 'unconfirmed hypothesis'} · confidence: {rc.confidence})
                        </span>
                      </div>
                      {rc.supportingEvidence && (
                        <div style={{ fontSize: 11, opacity: 0.8 }}>Evidence: {rc.supportingEvidence}</div>
                      )}
                      {rc.verificationStep && (
                        <div style={{ fontSize: 11, color: '#7dd3fc' }}>Verify: {rc.verificationStep}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className={styles.twoColGrid}>
            {/* Detected Anomalies */}
            <div style={{ border: '1px solid rgba(148,163,184,0.18)', borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Detected Anomalies</div>
              {analysis.detectedAnomalies.length === 0 ? (
                <div style={{ fontSize: 12, opacity: 0.7 }}>No anomalies detected in the current window.</div>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.5 }}>
                  {analysis.detectedAnomalies.map((anom, idx) => (
                    <li key={idx} style={{ marginBottom: 6 }}>
                      <strong>{anom.metric}</strong> ({anom.severity}): {anom.description}{' '}
                      <span style={{ opacity: 0.75 }}>[{anom.evidence}]</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Recommended Actions */}
            <div style={{ border: '1px solid rgba(148,163,184,0.18)', borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Recommended Actions</div>
              {analysis.recommendedActions.length === 0 ? (
                <div style={{ fontSize: 12, opacity: 0.7 }}>No immediate actions required.</div>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.5 }}>
                  {analysis.recommendedActions.map((act, idx) => (
                    <li key={idx} style={{ marginBottom: 6 }}>
                      <strong style={{ textTransform: 'uppercase', fontSize: 11 }}>[{act.priority}]</strong>{' '}
                      {act.action} — <span style={{ opacity: 0.8 }}>{act.rationale}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {analysis.limitations.length > 0 && (
            <div style={{ fontSize: 11, opacity: 0.72 }}>
              <strong>Analysis Limitations:</strong> {analysis.limitations.join(' · ')}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
