import { recordUsage } from '@/lib/cost/recordUsage';

export const DECISIONS_MODEL = 'gemini-decision-1';
const DECISIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/decisions';

/**
 * Call Google's Gemini Decisions API (v1beta / gemini-decision-1).
 * Evaluates up to 1,000 closed-set questions (noul, choice, score) in a single
 * forward pass with zero output tokens and calibrated probabilities.
 */
export async function createDecision({
  input,
  questions,
  apiKey,
  timeoutMs = 4500,
  feature = 'pyq-decide',
  userId = null,
  tier = null,
}) {
  const key = apiKey || process.env.GEMINI_API_KEY;
  if (!key) {
    return {
      ok: false,
      reason: 'missing_api_key',
      answers: null,
      usage: null,
      latencyMs: 0,
    };
  }

  if (!input || !questions || typeof questions !== 'object') {
    return {
      ok: false,
      reason: 'invalid_payload',
      answers: null,
      usage: null,
      latencyMs: 0,
    };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(DECISIONS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key,
      },
      body: JSON.stringify({
        model: DECISIONS_MODEL,
        input,
        questions,
      }),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const errObj = data?.error || {};
      const errCode = errObj.code || `http_${res.status}`;
      const isSafety = ['safety', 'prohibited_content', 'blocklist', 'image_safety', 'content_blocked'].includes(
        String(errCode).toLowerCase()
      );
      return {
        ok: false,
        blocked: isSafety,
        reason: isSafety ? 'safety_blocked' : 'api_error',
        errorCode: errCode,
        errorMessage: errObj.message || `Decisions API returned HTTP ${res.status}`,
        answers: null,
        usage: null,
        latencyMs,
      };
    }

    const usage = data?.usage || null;
    const inputTokens = Number(usage?.total_input_tokens || 0);

    if (inputTokens > 0) {
      Promise.resolve(
        recordUsage({
          provider: 'gemini',
          category: 'ai',
          feature,
          unit: 'tokens_in',
          quantity: inputTokens,
          userId,
          tier,
          meta: {
            model: DECISIONS_MODEL,
            cacheHit: false,
            latencyMs,
            outputTokens: 0,
          },
        })
      ).catch(() => {});
    }

    return {
      ok: true,
      model: DECISIONS_MODEL,
      answers: data?.answers || {},
      usage,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const timedOut = err?.name === 'AbortError';
    return {
      ok: false,
      reason: timedOut ? 'timeout' : 'network_error',
      errorMessage: err?.message || 'Decisions API request failed',
      answers: null,
      usage: null,
      latencyMs,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Extract sorted top options from a `choice` decision answer.
 */
export function topChoiceEntries(choiceAnswer, limit = 3, excludeKeys = []) {
  const probs = choiceAnswer?.probabilities;
  if (!probs || typeof probs !== 'object') return [];
  const excluded = new Set(excludeKeys);
  return Object.entries(probs)
    .filter(([k]) => !excluded.has(k))
    .map(([key, prob]) => ({ key, prob: Number(prob || 0) }))
    .sort((a, b) => b.prob - a.prob)
    .slice(0, limit);
}
