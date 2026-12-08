import { Application } from '../src/models/Application.js';
import { ProcessedEmail } from '../src/models/ProcessedEmail.js';
import { User } from '../src/models/User.js';
import { encrypt } from '../src/services/crypto.js';
import { createOllamaWithFallback, createRulesOnlyClassifier } from '../src/services/emailClassifier.js';
import { createGmailSync } from '../src/services/gmailSync.js';
import { OllamaUnavailableError } from '../src/services/ollamaClassifier.js';
import { SAMPLE, fakeGmail, gmailMessage } from './helpers/gmailFixtures.js';
import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memoryDb.js';

/** An email the keyword rules miss: no status phrase they know. */
const initechCall = gmailMessage({
  id: 'msg-initech-call',
  from: 'Initech Talent <talent@initech.com>',
  subject: 'Next steps',
  date: '2026-11-02T09:00:00Z',
  text: 'Hi Jane, we would love to find a time to chat about the Platform Engineer position you applied for.',
});

const INITECH = {
  is_job_application: true,
  company: 'Initech',
  role: 'Platform Engineer',
  status: 'Screening',
  summary: 'Initech wants to set up a call.',
};
const NOT_JOB = { is_job_application: false, company: null, role: null, status: null, summary: 'Not about an application.' };

/** Stand-in for the Ollama classifier: answers by Gmail message id. */
function fakeLlm(answers = {}, { available = true } = {}) {
  const calls = [];
  return {
    calls,
    model: 'ollama:fake',
    async checkAvailable() {
      return available ? { ok: true } : { ok: false, reason: 'not running' };
    },
    async classify(email) {
      calls.push(email.id);
      const answer = answers[email.id];
      if (typeof answer === 'function') return answer(email);
      return { ...(answer ?? NOT_JOB) };
    },
  };
}

let jane;

beforeAll(startMemoryDb, 120_000);
afterAll(stopMemoryDb);
beforeEach(async () => {
  await clearMemoryDb();
  jane = await User.create({
    googleId: 'g-jane',
    email: 'jane@example.com',
    gmailConnected: true,
    encryptedRefreshToken: encrypt('jane-token'),
  });
});

const rulesSync = (gmail) => createGmailSync({ createGmail: gmail.factory, classifier: createRulesOnlyClassifier() });
const llmSync = (gmail, llm, opts = {}) =>
  createGmailSync({ createGmail: gmail.factory, classifier: createOllamaWithFallback(llm), ...opts });
const processed = async () =>
  Object.fromEntries(
    (await ProcessedEmail.find({ userId: jane._id }).lean()).map((p) => [p.gmailMessageId, [p.result, p.classifiedBy]]),
  );

describe('second look: the local LLM re-reads emails the keyword rules turned away', () => {
  it('turns a missed email into an application, once', async () => {
    const gmail = fakeGmail([initechCall, SAMPLE.stripeConfirmation]);

    // Render's keyword sync reads the emails first and misses the Initech one.
    expect(await rulesSync(gmail).syncUser(jane._id)).toMatchObject({ created: 1, skipped: 1 });
    expect(await processed()).toEqual({
      'msg-initech-call': ['not_job', 'rules'],
      'msg-stripe-applied': ['job', 'rules'],
    });

    // A sync on the PC with Ollama re-reads only the missed one.
    const llm = fakeLlm({ 'msg-initech-call': INITECH });
    const stats = await llmSync(gmail, llm).syncUser(jane._id);
    expect(stats).toMatchObject({ newEmails: 0, created: 1, aiRechecked: 1 });
    expect(llm.calls).toEqual(['msg-initech-call']);

    const apps = await Application.find({ userId: jane._id }).sort({ company: 1 }).lean();
    expect(apps.map((a) => [a.company, a.role, a.status])).toEqual([
      ['Initech', 'Platform Engineer', 'Screening'],
      ['Stripe', 'Backend Engineer', 'Applied'],
    ]);
    expect(await processed()).toEqual({
      'msg-initech-call': ['job', 'ollama'],
      'msg-stripe-applied': ['job', 'rules'],
    });
    expect((await User.findById(jane._id).lean()).lastSyncResult.aiRechecked).toBe(1);

    // Next Ollama sync: nothing left to re-read.
    const again = await llmSync(gmail, llm).syncUser(jane._id);
    expect(again.aiRechecked).toBe(0);
    expect(llm.calls).toHaveLength(1);
  });

  it('marks emails the LLM also rejects, so they are not re-read', async () => {
    const gmail = fakeGmail([initechCall]);
    await rulesSync(gmail).syncUser(jane._id);
    const llm = fakeLlm();
    expect((await llmSync(gmail, llm).syncUser(jane._id)).aiRechecked).toBe(1);
    expect(await processed()).toEqual({ 'msg-initech-call': ['not_job', 'ollama'] });
    await llmSync(gmail, llm).syncUser(jane._id);
    expect(llm.calls).toHaveLength(1);
  });

  it('re-reads at most the limit, newest first, and the rest on later syncs', async () => {
    const ids = ['old', 'mid', 'new'];
    const gmail = fakeGmail(
      ids.map((id, i) => gmailMessage({ id, from: 'x@acme.com', subject: 'Hello', date: `2026-11-0${i + 1}T09:00:00Z`, text: 'Hi' })),
    );
    await ProcessedEmail.insertMany(
      ids.map((id, i) => ({ userId: jane._id, gmailMessageId: id, result: 'not_job', processedAt: new Date(2026, 10, i + 1) })),
    );

    const llm = fakeLlm();
    expect((await llmSync(gmail, llm, { recheckLimit: 2 }).syncUser(jane._id)).aiRechecked).toBe(2);
    expect(llm.calls.sort()).toEqual(['mid', 'new']);
    expect((await llmSync(gmail, llm, { recheckLimit: 2 }).syncUser(jane._id)).aiRechecked).toBe(1);
    expect(llm.calls).toContain('old');
  });

  it('records fresh emails the LLM classified, and skips the second look when Ollama is down', async () => {
    const gmail = fakeGmail([initechCall]);
    const down = fakeLlm({ 'msg-initech-call': INITECH }, { available: false });
    const stats = await llmSync(gmail, down).syncUser(jane._id);
    expect(stats).not.toHaveProperty('aiRechecked');
    expect(down.calls).toHaveLength(0);
    expect(await processed()).toEqual({ 'msg-initech-call': ['not_job', 'rules'] });

    await ProcessedEmail.deleteMany({});
    const up = fakeLlm({ 'msg-initech-call': INITECH });
    expect(await llmSync(gmail, up).syncUser(jane._id)).toMatchObject({ newEmails: 1, created: 1, aiRechecked: 0 });
    expect(await processed()).toEqual({ 'msg-initech-call': ['job', 'ollama'] });
  });

  it('leaves emails for the next sync when Ollama stops answering, and gives up on deleted ones', async () => {
    const gmail = fakeGmail([initechCall]);
    await rulesSync(gmail).syncUser(jane._id);
    await ProcessedEmail.create({ userId: jane._id, gmailMessageId: 'msg-deleted', result: 'not_job' });

    const dying = fakeLlm({
      'msg-initech-call': () => {
        throw new OllamaUnavailableError('gone');
      },
    });
    expect((await llmSync(gmail, dying).syncUser(jane._id)).aiRechecked).toBe(0);
    expect(await processed()).toEqual({
      'msg-initech-call': ['not_job', 'rules'],
      'msg-deleted': ['not_job', 'ollama'],
    });
  });
});
