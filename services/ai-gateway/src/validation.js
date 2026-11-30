import { isAllowedFreeModel } from './modelPolicy.js';

/**
 * Request validation and normalization for POST /api/analyze payloads.
 */

const VALID_SEVERITIES = new Set(['critical', 'high', 'medium', 'low', 'normal']);
const VALID_RISK_LEVELS = new Set(['critical', 'high', 'medium', 'low']);
const VALID_CONFIDENCE = new Set(['high', 'medium', 'low']);
const VALID_TRENDS = new Set(['degrading', 'stable', 'improving', 'unknown']);
const VALID_COMPLETENESS = new Set(['complete', 'partial', 'limited']);
const VALID_PRIORITIES = new Set(['immediate', 'short_term', 'preventive']);

export function validateAnalyzeRequest(body) {
  const errors = [];

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, errors: ['Request body must be a JSON object.'] };
  }

  const hasKpis = body.kpis && typeof body.kpis === 'object' && !Array.isArray(body.kpis) && hasFiniteNumericMetric(body.kpis);
  const hasSeries = Array.isArray(body.series) && body.series.length > 0;
  const hasServices = Array.isArray(body.services) && body.services.length > 0;
  const hasIncidents = Array.isArray(body.incidents) && body.incidents.length > 0;

  if (!hasKpis && !hasSeries && !hasServices && !hasIncidents) {
    errors.push(
      'Telemetry payload must include at least one non-empty measured dataset (kpis, series, services, or incidents).'
    );
  }

  if (body.series !== undefined && !Array.isArray(body.series)) {
    errors.push('Field "series" must be an array when provided.');
  } else if (Array.isArray(body.series) && body.series.length > 50) {
    errors.push('Field "series" exceeds maximum of 50 series summaries per analysis request.');
  }

  if (body.services !== undefined && !Array.isArray(body.services)) {
    errors.push('Field "services" must be an array when provided.');
  }

  if (body.incidents !== undefined && !Array.isArray(body.incidents)) {
    errors.push('Field "incidents" must be an array when provided.');
  }

  if (body.timeRange !== undefined && (typeof body.timeRange !== 'object' || body.timeRange === null)) {
    errors.push('Field "timeRange" must be an object with "from" and "to" when provided.');
  }

  if (body.thresholds !== undefined && (typeof body.thresholds !== 'object' || body.thresholds === null)) {
    errors.push('Field "thresholds" must be an object when provided.');
  }

  if (body.models !== undefined) {
    errors.push('Field "models" (fallback model arrays) is disallowed; paid fallbacks are strictly disabled.');
  }

  if (body.model !== undefined && !isAllowedFreeModel(body.model)) {
    errors.push(
      'Field "model" was rejected: OpsPulse AI strictly permits only "openrouter/free" or verified ":free" model IDs.'
    );
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  // Build sanitized compact telemetry snapshot for prompt stability and token control
  const sanitized = {
    timeRange: {
      from: sanitizeString(body.timeRange?.from, 64) || 'unspecified',
      to: sanitizeString(body.timeRange?.to, 64) || 'unspecified',
    },
    thresholds: sanitizeThresholds(body.thresholds),
    kpis: sanitizeKpis(body.kpis),
    series: Array.isArray(body.series)
      ? body.series.slice(0, 20).map((s) => ({
          name: sanitizeString(s?.name, 80) || 'series',
          unit: sanitizeString(s?.unit, 32) || '',
          latest: toNullableNumber(s?.latest),
          min: toNullableNumber(s?.min),
          max: toNullableNumber(s?.max),
          avg: toNullableNumber(s?.avg),
          count: toNullableNumber(s?.count),
          recentPoints: Array.isArray(s?.recentPoints)
            ? s.recentPoints.slice(-16).map((pt) => ({
                time: sanitizeString(pt?.time, 40),
                value: toNullableNumber(pt?.value),
              }))
            : [],
        }))
      : [],
    services: Array.isArray(body.services)
      ? body.services.slice(0, 30).map((svc) => ({
          service: sanitizeString(svc?.service, 80),
          status: sanitizeString(svc?.status, 32),
          region: sanitizeString(svc?.region, 32),
          cpu_usage: toNullableNumber(svc?.cpu_usage),
          memory_usage: toNullableNumber(svc?.memory_usage),
          api_latency_ms: toNullableNumber(svc?.api_latency_ms),
          error_rate_pct: toNullableNumber(svc?.error_rate_pct),
          throughput_rps: toNullableNumber(svc?.throughput_rps),
        }))
      : [],
    incidents: Array.isArray(body.incidents)
      ? body.incidents.slice(0, 30).map((inc) => ({
          id: sanitizeString(inc?.id, 32),
          timestamp: sanitizeString(inc?.timestamp, 48),
          severity: sanitizeString(inc?.severity, 24),
          status: sanitizeString(inc?.status, 24),
          service: sanitizeString(inc?.service, 64),
          title: sanitizeString(inc?.title, 160),
          affected_metric: sanitizeString(inc?.affected_metric, 48),
          peak_value: toNullableNumber(inc?.peak_value),
          duration_minutes: toNullableNumber(inc?.duration_minutes),
        }))
      : [],
    question: sanitizeString(body.question, 300) || null,
  };

  return { valid: true, errors: [], payload: sanitized };
}

function hasFiniteNumericMetric(kpis) {
  return Object.values(kpis).some((val) => typeof val === 'number' && Number.isFinite(val));
}

function toNullableNumber(v) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null;
}

function sanitizeString(v, maxLen = 128) {
  if (v === null || v === undefined) {
    return '';
  }
  return String(v).trim().slice(0, maxLen);
}

function sanitizeThresholds(thresholds) {
  if (!thresholds || typeof thresholds !== 'object') {
    return {};
  }
  return {
    cpuWarning: toNullableNumber(thresholds.cpuWarning),
    memoryWarning: toNullableNumber(thresholds.memoryWarning),
    errorRateWarning: toNullableNumber(thresholds.errorRateWarning),
  };
}

function sanitizeKpis(kpis) {
  if (!kpis || typeof kpis !== 'object') {
    return {};
  }
  const clean = {};
  for (const [key, value] of Object.entries(kpis).slice(0, 20)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      clean[sanitizeString(key, 48)] = Math.round(value * 1000) / 1000;
    } else if (typeof value === 'string') {
      clean[sanitizeString(key, 48)] = sanitizeString(value, 64);
    }
  }
  return clean;
}

/**
 * Error thrown when an upstream LLM completion cannot be parsed or normalized
 * into the OpsPulse analysis schema.
 */
export class AnalysisParseError extends Error {
  constructor(message, code = 'invalid_model_json', detail = null) {
    super(message);
    this.name = 'AnalysisParseError';
    this.code = code;
    this.detail = detail;
  }
}

/**
 * Extracts and validates structured JSON from an LLM completion string.
 */
export function parseAndNormalizeAnalysis(rawText) {
  if (rawText === null || rawText === undefined || typeof rawText !== 'string' || !rawText.trim()) {
    throw new AnalysisParseError('Model returned an empty response.', 'empty_model_response');
  }

  let jsonText = rawText.trim();
  const fenceMatch = jsonText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    jsonText = fenceMatch[1].trim();
  }

  const firstBrace = jsonText.indexOf('{');
  const lastBrace = jsonText.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    jsonText = jsonText.slice(firstBrace, lastBrace + 1);
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new AnalysisParseError(
      `Model response was not valid JSON: ${err instanceof Error ? err.message : 'parse failure'}`,
      'invalid_model_json',
      err instanceof Error ? err.message : String(err)
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AnalysisParseError('Parsed AI response is not a JSON object.', 'invalid_model_json');
  }

  const hasRecognizedField =
    (typeof parsed.incidentSummary === 'string' && parsed.incidentSummary.trim().length > 0) ||
    Array.isArray(parsed.measuredFindings) ||
    Array.isArray(parsed.detectedAnomalies) ||
    Array.isArray(parsed.possibleRootCauses) ||
    Array.isArray(parsed.recommendedActions);

  if (!hasRecognizedField) {
    throw new AnalysisParseError(
      'Parsed JSON object is missing required OpsPulse analysis fields (incidentSummary or findings arrays).',
      'json_normalization_error'
    );
  }

  try {
    const severity = String(parsed.severity || 'medium').toLowerCase();

    return {
      incidentSummary: String(parsed.incidentSummary || 'No summary provided by model.'),
      severity: VALID_SEVERITIES.has(severity) ? severity : 'medium',
      measuredFindings: Array.isArray(parsed.measuredFindings)
        ? parsed.measuredFindings.slice(0, 12).map((item) => ({
            metric: String(item?.metric || 'unknown'),
            observation: String(item?.observation || ''),
            thresholdBreached: Boolean(item?.thresholdBreached),
          }))
        : [],
      detectedAnomalies: Array.isArray(parsed.detectedAnomalies)
        ? parsed.detectedAnomalies.slice(0, 12).map((item) => {
            const sev = String(item?.severity || 'medium').toLowerCase();
            return {
              metric: String(item?.metric || 'unknown'),
              description: String(item?.description || ''),
              evidence: String(item?.evidence || ''),
              severity: VALID_SEVERITIES.has(sev) && sev !== 'normal' ? sev : 'medium',
            };
          })
        : [],
      possibleRootCauses: Array.isArray(parsed.possibleRootCauses)
        ? parsed.possibleRootCauses.slice(0, 10).map((item) => {
            const conf = String(item?.confidence || 'low').toLowerCase();
            return {
              hypothesis: String(item?.hypothesis || ''),
              confidence: VALID_CONFIDENCE.has(conf) ? conf : 'low',
              supportingEvidence: String(item?.supportingEvidence || ''),
              verificationStep: String(item?.verificationStep || ''),
              // Hypotheses remain unconfirmed unless explicitly verified outside metrics alone
              confirmed: Boolean(item?.confirmed) && conf === 'high' && String(item?.supportingEvidence || '').length > 0,
            };
          })
        : [],
      recommendedActions: Array.isArray(parsed.recommendedActions)
        ? parsed.recommendedActions.slice(0, 10).map((item) => {
            const pri = String(item?.priority || 'short_term').toLowerCase();
            return {
              priority: VALID_PRIORITIES.has(pri) ? pri : 'short_term',
              action: String(item?.action || ''),
              rationale: String(item?.rationale || ''),
            };
          })
        : [],
      riskAssessment: {
        overallRisk: VALID_RISK_LEVELS.has(String(parsed.riskAssessment?.overallRisk || '').toLowerCase())
          ? String(parsed.riskAssessment.overallRisk).toLowerCase()
          : 'medium',
        impactScope: String(parsed.riskAssessment?.impactScope || 'Not specified from available metrics.'),
        trend: VALID_TRENDS.has(String(parsed.riskAssessment?.trend || '').toLowerCase())
          ? String(parsed.riskAssessment.trend).toLowerCase()
          : 'unknown',
        dataCompleteness: VALID_COMPLETENESS.has(String(parsed.riskAssessment?.dataCompleteness || '').toLowerCase())
          ? String(parsed.riskAssessment.dataCompleteness).toLowerCase()
          : 'partial',
      },
      limitations: Array.isArray(parsed.limitations) ? parsed.limitations.slice(0, 8).map(String) : [],
    };
  } catch (err) {
    throw new AnalysisParseError(
      `Failed to normalize parsed AI response: ${err instanceof Error ? err.message : 'normalization error'}`,
      'json_normalization_error',
      err instanceof Error ? err.message : String(err)
    );
  }
}
