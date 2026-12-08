/**
 * Picks the email classifier from CLASSIFIER:
 * - rules (default): the offline keyword rules, everywhere (e.g. on Render).
 * - ollama: a local Ollama model, with the keyword rules as a fallback whenever
 *   Ollama isn't running or fails on an email, so a sync never breaks.
 *
 * Every result carries `classifiedBy` ('rules' | 'ollama'), which the sync
 * stores so emails the rules turned away can get one second look from the LLM.
 */
import { env, isTest } from '../config/env.js';
import { OllamaUnavailableError, createOllamaClassifier } from './ollamaClassifier.js';
import { createRuleClassifier } from './ruleClassifier.js';

function warn(...args) {
  if (!isTest) console.warn('[classifier]', ...args);
}

/** Keyword rules only. */
export function createRulesOnlyClassifier() {
  const rules = createRuleClassifier();
  return {
    model: rules.model,
    canRecheck: false,
    async prepare() {
      return false;
    },
    async classify(email) {
      return { ...(await rules.classify(email)), classifiedBy: 'rules' };
    },
  };
}

/** Ollama first, keyword rules when it can't answer. `llm` is injectable for tests. */
export function createOllamaWithFallback(llm) {
  const rules = createRuleClassifier();
  let available = false;

  return {
    model: llm.model,
    canRecheck: true,
    get available() {
      return available;
    },
    /** Checks Ollama once per sync; until it answers, every email uses the rules. */
    async prepare() {
      const { ok, reason } = await llm.checkAvailable();
      available = ok;
      if (!ok) warn(`Ollama unavailable, using keyword rules for this sync: ${reason}`);
      return ok;
    },
    async classify(email) {
      if (available) {
        try {
          return { ...(await llm.classify(email)), classifiedBy: 'ollama' };
        } catch (err) {
          if (err instanceof OllamaUnavailableError) {
            available = false;
            warn(`Ollama stopped answering, using keyword rules for the rest of this sync: ${err.message}`);
          } else {
            warn(`Ollama could not classify ${email.id ?? 'an email'}, using keyword rules: ${err.message}`);
          }
        }
      }
      return { ...(await rules.classify(email)), classifiedBy: 'rules' };
    },
    /** LLM only, no fallback: for re-reading emails the rules already turned away. */
    async recheck(email) {
      try {
        return await llm.classify(email);
      } catch (err) {
        if (err instanceof OllamaUnavailableError) available = false;
        throw err;
      }
    },
  };
}

export function createEmailClassifier({
  kind = env.CLASSIFIER,
  baseUrl = env.OLLAMA_URL,
  model = env.OLLAMA_MODEL,
  numGpu = env.OLLAMA_NUM_GPU,
} = {}) {
  if (kind !== 'ollama') return createRulesOnlyClassifier();
  return createOllamaWithFallback(createOllamaClassifier({ baseUrl, model, numGpu }));
}
