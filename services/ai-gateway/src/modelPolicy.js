/**
 * Free-only OpenRouter model enforcement policy.
 * Guarantees paid models and paid fallback arrays are never selected or forwarded.
 */

export const DEFAULT_FREE_MODEL = 'openrouter/free';

// Matches verified OpenRouter ":free" slugs such as "meta-llama/llama-3.3-70b-instruct:free"
// while rejecting whitespace, comma-separated fallback lists, query strings, or paid models.
const FREE_VARIANT_MODEL_REGEX = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+:free$/;

export function resolveConfiguredModel(rawModel) {
  if (typeof rawModel !== 'string') {
    return DEFAULT_FREE_MODEL;
  }
  const trimmed = rawModel.trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_FREE_MODEL;
}

export function isAllowedFreeModel(modelId) {
  if (typeof modelId !== 'string') {
    return false;
  }
  const trimmed = modelId.trim();
  if (!trimmed || /[\s,?#]/.test(trimmed)) {
    return false;
  }
  return trimmed === DEFAULT_FREE_MODEL || FREE_VARIANT_MODEL_REGEX.test(trimmed);
}
