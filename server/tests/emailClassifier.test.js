import {
  ClassificationError,
  SYSTEM_PROMPT,
  buildUserMessage,
  createEmailClassifier,
  extractJsonObject,
  parseClassification,
} from '../src/services/emailClassifier.js';
import { parseGmailMessage } from '../src/services/gmailParser.js';
import { SAMPLE, fakeAnthropic } from './helpers/gmailFixtures.js';

const job = {
  is_job_application: true,
  company: 'Acme',
  role: 'SRE',
  status: 'Interview',
  summary: 'Interview scheduled.',
};

describe('parseClassification', () => {
  it('extracts the first JSON object from surrounding text', () => {
    const text = `Here you go:\n${JSON.stringify(job)}\nLet me know if you need anything else. {"other": 1}`;
    expect(parseClassification(text)).toEqual(job);
  });

  it('handles braces inside JSON strings', () => {
    const withBraces = { ...job, summary: 'Mentions {curly} braces and "quotes"' };
    expect(extractJsonObject(`x ${JSON.stringify(withBraces)} y`)).toBe(JSON.stringify(withBraces));
    expect(parseClassification(JSON.stringify(withBraces)).summary).toBe('Mentions {curly} braces and "quotes"');
  });

  it('normalises non-job results to null fields', () => {
    const result = parseClassification(
      JSON.stringify({ is_job_application: false, company: 'LinkedIn', role: 'x', status: 'Applied', summary: 'Alert' }),
    );
    expect(result).toEqual({ is_job_application: false, company: null, role: null, status: null, summary: 'Alert' });
  });

  it('trims whitespace and turns empty role into null', () => {
    const result = parseClassification(JSON.stringify({ ...job, company: '  Acme  Corp ', role: '   ' }));
    expect(result.company).toBe('Acme Corp');
    expect(result.role).toBeNull();
  });

  it.each([
    ['no JSON at all', 'I cannot help with that.'],
    ['truncated JSON', '{"is_job_application": true, "company": "Acme"'],
    ['invalid JSON', '{is_job_application: true}'],
    ['an unknown status', JSON.stringify({ ...job, status: 'Ghosted' })],
    ['a job email without company', JSON.stringify({ ...job, company: null })],
    ['a job email without status', JSON.stringify({ ...job, status: null })],
    ['a missing boolean', JSON.stringify({ company: 'Acme', status: 'Applied', summary: '' })],
  ])('throws ClassificationError for %s', (_label, text) => {
    expect(() => parseClassification(text)).toThrow(ClassificationError);
  });
});

describe('createEmailClassifier', () => {
  const email = parseGmailMessage(SAMPLE.workdayGlobex);

  it('sends the configured model, rules, JSON schema and the email content', async () => {
    const anthropic = fakeAnthropic();
    const classifier = createEmailClassifier({ client: anthropic, model: 'claude-haiku-5-5' });
    await classifier.classify(email);

    const [request] = anthropic.calls;
    expect(request.model).toBe('claude-haiku-5-5');
    expect(request.system).toBe(SYSTEM_PROMPT);
    expect(request.output_config.format.type).toBe('json_schema');
    expect(request.output_config.format.schema.required).toEqual(
      expect.arrayContaining(['is_job_application', 'company', 'role', 'status', 'summary']),
    );
    expect(request.messages).toEqual([{ role: 'user', content: buildUserMessage(email) }]);
    expect(request.messages[0].content).toContain('Globex Corporation');
    expect(request.messages[0].content).toContain('From: Workday <globex@myworkday.com>');
  });

  it('extracts the employer from a Workday email, not the sending platform', async () => {
    expect(SYSTEM_PROMPT).toMatch(/company from the email text, not from the sender's domain/);
    expect(SYSTEM_PROMPT).toMatch(/Workday/);
    const classifier = createEmailClassifier({ client: fakeAnthropic(), model: 'm' });
    const result = await classifier.classify(email);
    expect(result).toMatchObject({ company: 'Globex Corporation', role: 'Data Analyst', status: 'Applied' });
    expect(result.company).not.toMatch(/workday/i);
  });

  it('marks job alerts as not job applications', async () => {
    const classifier = createEmailClassifier({ client: fakeAnthropic(), model: 'm' });
    const result = await classifier.classify(parseGmailMessage(SAMPLE.linkedinJobAlert));
    expect(result.is_job_application).toBe(false);
  });

  it('treats refusals and truncated replies as classification errors', async () => {
    const refusing = { messages: { create: async () => ({ stop_reason: 'refusal', stop_details: { category: null }, content: [] }) } };
    await expect(createEmailClassifier({ client: refusing, model: 'm' }).classify(email)).rejects.toThrow(ClassificationError);

    const truncated = { messages: { create: async () => ({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"is_' }] }) } };
    await expect(createEmailClassifier({ client: truncated, model: 'm' }).classify(email)).rejects.toThrow(/max_tokens/);
  });

  it('lets API errors propagate (they are retried by the sync)', async () => {
    const failing = { messages: { create: async () => { throw Object.assign(new Error('overloaded'), { status: 529 }); } } };
    await expect(createEmailClassifier({ client: failing, model: 'm' }).classify(email)).rejects.not.toBeInstanceOf(
      ClassificationError,
    );
  });
});
