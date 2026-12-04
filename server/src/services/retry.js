/**
 * Retry with exponential backoff + jitter for transient failures (HTTP 429,
 * 5xx and network resets). Used for Gmail calls; the Anthropic SDK has its own
 * equivalent built in (configured via maxRetries in emailClassifier.js).
 */
const NETWORK_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'EAI_AGAIN', 'ENOTFOUND', 'EPIPE']);

export function statusOf(err) {
  const status = err?.status ?? err?.response?.status ?? err?.code;
  return typeof status === 'number' ? status : Number.parseInt(status, 10) || undefined;
}

export function isTransient(err) {
  const status = statusOf(err);
  if (status === 429 || (status >= 500 && status < 600)) return true;
  return NETWORK_CODES.has(err?.code);
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function withRetry(fn, { retries = 4, baseMs = 500, maxMs = 8000, isRetryable = isTransient, sleep = defaultSleep } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      if (attempt >= retries || !isRetryable(err)) throw err;
      const backoff = Math.min(maxMs, baseMs * 2 ** attempt);
      await sleep(backoff / 2 + Math.random() * (backoff / 2));
    }
  }
}
