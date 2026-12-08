import { createOllamaWithFallback, createRulesOnlyClassifier } from '../src/services/emailClassifier.js';
import {
  LLM_BODY_CHARS,
  OllamaUnavailableError,
  createOllamaClassifier,
  normalizeResult,
} from '../src/services/ollamaClassifier.js';

const EMAIL = {
  id: 'm1',
  from: 'Initech Talent <talent@initech.com>',
  subject: 'Next steps',
  date: new Date('2026-11-02T09:00:00Z'),
  body: 'Hi Jane, we would love to find a time to chat about the Platform Engineer position you applied for.',
};

const reply = (raw, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  async json() {
    return { message: { content: typeof raw === 'string' ? raw : JSON.stringify(raw) } };
  },
});

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    return handler(url, init);
  };
  fn.calls = calls;
  return fn;
}

describe('normalizeResult', () => {
  it('keeps a valid job result', () => {
    const raw = { is_job_application: true, company: 'Initech', role: 'Platform Engineer', status: 'Screening', summary: 'Wants a call.' };
    expect(normalizeResult(raw, EMAIL)).toEqual({ ...raw });
  });

  it('replaces a platform with the employer from the sender, drops a role equal to the company', () => {
    const raw = { is_job_application: true, company: 'Workday', role: 'initech', status: 'Applied', summary: '' };
    expect(normalizeResult(raw, EMAIL)).toEqual({
      is_job_application: true,
      company: 'Initech',
      role: null,
      status: 'Applied',
      summary: 'Initech confirmed the application.',
    });
  });

  it('prefers the keyword rules\' stage when they find one, and strips "Careers" from the company', () => {
    const email = {
      ...EMAIL,
      body: 'Thanks for applying. If your profile matches, we will contact you to schedule an interview.',
    };
    const raw = { summary: 'x', status: 'Screening', company: 'Initech Careers', role: '' };
    expect(normalizeResult(raw, email)).toMatchObject({ status: 'Applied', company: 'Initech', role: null });
  });

  it('treats "None", unknown statuses and missing companies as not a job email', () => {
    expect(normalizeResult({ is_job_application: true, company: 'Initech', role: '', status: 'None', summary: 'x' }, EMAIL))
      .toMatchObject({ is_job_application: false, company: null, status: null });
    expect(normalizeResult({ is_job_application: true, company: 'Initech', role: '', status: 'Hired', summary: 'x' }, EMAIL))
      .toMatchObject({ is_job_application: false });
    const fromGmail = { ...EMAIL, from: 'Jane <jane@gmail.com>' };
    expect(normalizeResult({ is_job_application: true, company: '', role: '', status: 'Applied', summary: '' }, fromGmail))
      .toMatchObject({ is_job_application: false, summary: expect.stringMatching(/company could not be identified/) });
  });
});

describe('createOllamaClassifier', () => {
  it('asks the model for schema-constrained JSON with a trimmed body', async () => {
    const fetch = fakeFetch(() =>
      reply({ is_job_application: true, company: 'Initech', role: 'Platform Engineer', status: 'Screening', summary: 'Call.' }),
    );
    const llm = createOllamaClassifier({ baseUrl: 'http://ollama.test:11434/', model: 'qwen2.5:3b', fetch });
    const result = await llm.classify({ ...EMAIL, body: 'x'.repeat(LLM_BODY_CHARS + 500) });

    expect(result).toMatchObject({ is_job_application: true, company: 'Initech', status: 'Screening' });
    const [{ url, body }] = fetch.calls;
    expect(url).toBe('http://ollama.test:11434/api/chat');
    expect(body).toMatchObject({ model: 'qwen2.5:3b', stream: false, options: { temperature: 0 } });
    expect(body.format.properties.status.enum).toEqual(expect.arrayContaining(['Applied', 'Rejected', 'None']));
    const user = body.messages.find((m) => m.role === 'user').content;
    expect(user).toContain('From: Initech Talent <talent@initech.com>');
    expect(user).toContain('Date: 2026-11-02');
    expect(user.match(/x+$/)[0]).toHaveLength(LLM_BODY_CHARS);
  });

  it('never sends job alerts to the model', async () => {
    const fetch = fakeFetch(() => reply({}));
    const llm = createOllamaClassifier({ fetch });
    const result = await llm.classify({ ...EMAIL, subject: '30+ new jobs for "backend engineer"' });
    expect(result.is_job_application).toBe(false);
    expect(fetch.calls).toHaveLength(0);
  });

  it('reports Ollama down or a model not pulled as OllamaUnavailableError, bad output as a plain error', async () => {
    const down = createOllamaClassifier({
      fetch: async () => {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      },
    });
    await expect(down.classify(EMAIL)).rejects.toThrow(OllamaUnavailableError);

    const notPulled = createOllamaClassifier({ fetch: async () => reply('', 404) });
    await expect(notPulled.classify(EMAIL)).rejects.toThrow(/ollama pull/);

    const garbled = createOllamaClassifier({ fetch: async () => reply('not json') });
    const err = await garbled.classify(EMAIL).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(OllamaUnavailableError);
  });

  it('checkAvailable needs Ollama running with the model pulled', async () => {
    const tags = (names) => async () => ({ ok: true, status: 200, json: async () => ({ models: names.map((name) => ({ name })) }) });
    expect(await createOllamaClassifier({ model: 'qwen2.5:3b', fetch: tags(['qwen2.5:3b']) }).checkAvailable()).toEqual({ ok: true });
    expect(await createOllamaClassifier({ model: 'llama3.2', fetch: tags(['llama3.2:latest']) }).checkAvailable()).toEqual({ ok: true });
    expect(await createOllamaClassifier({ model: 'qwen2.5:3b', fetch: tags(['llama3.2:latest']) }).checkAvailable())
      .toEqual({ ok: false, reason: expect.stringMatching(/not pulled/) });
    const down = createOllamaClassifier({
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });
    expect(await down.checkAvailable()).toEqual({ ok: false, reason: expect.stringMatching(/not reachable/) });
  });
});

describe('createOllamaWithFallback', () => {
  const RULES_EMAIL = {
    id: 'm2',
    from: 'Stripe Recruiting <no-reply@stripe.com>',
    subject: 'Thank you for applying to Stripe',
    body: 'Thanks for applying for the Backend Engineer role at Stripe.',
  };
  const llmAnswer = { is_job_application: true, company: 'Stripe', role: 'Backend Engineer', status: 'Applied', summary: 'LLM' };

  function fakeLlm({ available = true, classify = async () => ({ ...llmAnswer }) } = {}) {
    return { model: 'ollama:fake', checkAvailable: async () => (available ? { ok: true } : { ok: false, reason: 'down' }), classify };
  }

  it('uses the LLM once Ollama answers', async () => {
    const c = createOllamaWithFallback(fakeLlm());
    expect(await c.prepare()).toBe(true);
    expect(await c.classify(RULES_EMAIL)).toEqual({ ...llmAnswer, classifiedBy: 'ollama' });
  });

  it('falls back to the keyword rules when Ollama is down or fails on an email', async () => {
    const down = createOllamaWithFallback(fakeLlm({ available: false }));
    expect(await down.prepare()).toBe(false);
    expect(await down.classify(RULES_EMAIL)).toMatchObject({ company: 'Stripe', classifiedBy: 'rules' });

    const flaky = createOllamaWithFallback(
      fakeLlm({
        classify: async () => {
          throw new Error('Ollama returned invalid JSON');
        },
      }),
    );
    await flaky.prepare();
    expect(await flaky.classify(RULES_EMAIL)).toMatchObject({ company: 'Stripe', classifiedBy: 'rules' });
    expect(flaky.available).toBe(true);

    const dies = createOllamaWithFallback(
      fakeLlm({
        classify: async () => {
          throw new OllamaUnavailableError('gone');
        },
      }),
    );
    await dies.prepare();
    expect(await dies.classify(RULES_EMAIL)).toMatchObject({ classifiedBy: 'rules' });
    expect(dies.available).toBe(false);
  });

  it('rules-only classifier never rechecks', async () => {
    const c = createRulesOnlyClassifier();
    expect(c.canRecheck).toBe(false);
    expect(await c.prepare()).toBe(false);
    expect(await c.classify(RULES_EMAIL)).toMatchObject({ company: 'Stripe', classifiedBy: 'rules' });
  });
});
