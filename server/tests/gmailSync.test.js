import request from 'supertest';
import { createApp } from '../src/app.js';
import { Application } from '../src/models/Application.js';
import { ProcessedEmail } from '../src/models/ProcessedEmail.js';
import { StatusEvent } from '../src/models/StatusEvent.js';
import { User } from '../src/models/User.js';
import { encrypt } from '../src/services/crypto.js';
import { GmailApiDisabledError, GmailAuthError, GmailClientMismatchError } from '../src/services/gmailClient.js';
import { SEARCH_TERMS, createGmailSync } from '../src/services/gmailSync.js';
import { signSession } from '../src/services/session.js';
import { CLASSIFICATIONS, SAMPLE, fakeClassifier, fakeGmail, gmailMessage } from './helpers/gmailFixtures.js';
import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memoryDb.js';

const ORIGIN = 'http://localhost:5173';
const REFRESH_TOKEN = '1//jane-refresh-token';

let jane;
let bob;

function setup(messages, { classifications = CLASSIFICATIONS, overrides = {}, listDelayMs } = {}) {
  const gmail = fakeGmail(messages, { listDelayMs });
  const classifier = fakeClassifier(classifications, overrides);
  const sync = createGmailSync({ createGmail: gmail.factory, classifier });
  return { gmail, classifier, sync };
}

const allSamples = () => [SAMPLE.stripeRejectionNoRole, SAMPLE.linkedinJobAlert, SAMPLE.stripeConfirmation, SAMPLE.workdayGlobex];

beforeAll(startMemoryDb, 120_000);
afterAll(stopMemoryDb);
beforeEach(async () => {
  await clearMemoryDb();
  [jane, bob] = await User.create([
    { googleId: 'g-jane', email: 'jane@example.com', gmailConnected: true, encryptedRefreshToken: encrypt(REFRESH_TOKEN) },
    { googleId: 'g-bob', email: 'bob@example.com', gmailConnected: true, encryptedRefreshToken: encrypt('bob-token') },
  ]);
});

describe('syncUser: sample emails end to end', () => {
  it('imports confirmations, applies a role-less rejection, extracts Workday employers and ignores job alerts', async () => {
    const { gmail, classifier, sync } = setup(allSamples());
    const stats = await sync.syncUser(jane._id);

    expect(stats).toEqual({ scanned: 4, newEmails: 4, created: 2, updated: 1, skipped: 1, errors: 0 });
    expect(gmail.state.tokens).toEqual([REFRESH_TOKEN]);
    expect(classifier.calls).toHaveLength(4);

    const apps = await Application.find({ userId: jane._id }).sort({ company: 1 }).lean();
    expect(apps.map((a) => [a.company, a.role, a.status, a.origin, a.needsReview])).toEqual([
      ['Globex Corporation', 'Data Analyst', 'Applied', 'gmail', true],
      ['Stripe', 'Backend Engineer', 'Rejected', 'gmail', true],
    ]);
    // The Workday-sent email produced the employer, not the platform.
    expect(apps.some((a) => /workday/i.test(a.company))).toBe(false);
    // Applied date comes from the confirmation email.
    expect(apps[1].appliedAt.toISOString()).toBe('2026-10-02T09:00:00.000Z');

    const stripeEvents = await StatusEvent.find({ applicationId: apps[1]._id }).sort({ date: 1 }).lean();
    expect(stripeEvents.map((e) => [e.status, e.source, e.gmailMessageId, e.subject])).toEqual([
      ['Applied', 'gmail', 'msg-stripe-applied', 'Thank you for applying to Stripe'],
      ['Rejected', 'gmail', 'msg-stripe-rejected', 'An update on your application'],
    ]);
    expect(stripeEvents[1].summary).toMatch(/not moving forward/);

    const processed = await ProcessedEmail.find({ userId: jane._id }).lean();
    expect(Object.fromEntries(processed.map((p) => [p.gmailMessageId, p.result]))).toEqual({
      'msg-stripe-applied': 'job',
      'msg-stripe-rejected': 'job',
      'msg-workday-globex': 'job',
      'msg-linkedin-alert': 'not_job',
    });

    const user = await User.findById(jane._id).lean();
    expect(user.syncInProgress).toBe(false);
    expect(user.lastSyncedAt).toBeInstanceOf(Date);
    expect(user.lastSyncResult).toMatchObject({ ...stats, error: null, trigger: 'manual' });
  });

  it('never persists email bodies', async () => {
    const { sync } = setup(allSamples());
    await sync.syncUser(jane._id);
    const everything = JSON.stringify([
      await Application.find().lean(),
      await StatusEvent.find().lean(),
      await ProcessedEmail.find().lean(),
      await User.find().lean(),
    ]);
    expect(everything).not.toMatch(/BODY-MARKER/);
  });

  it('processes emails oldest first regardless of the order Gmail returns them', async () => {
    // Rejection is listed first but dated after the confirmation.
    const { sync } = setup([SAMPLE.stripeRejectionNoRole, SAMPLE.stripeConfirmation]);
    await sync.syncUser(jane._id);
    const apps = await Application.find({ userId: jane._id }).lean();
    expect(apps).toHaveLength(1);
    expect(apps[0].status).toBe('Rejected');
  });
});

describe('duplicates and incremental sync', () => {
  it('skips message ids already processed and searches from lastSyncedAt', async () => {
    const { gmail, classifier, sync } = setup(allSamples());
    await sync.syncUser(jane._id);
    const second = await sync.syncUser(jane._id);

    expect(second).toEqual({ scanned: 4, newEmails: 0, created: 0, updated: 0, skipped: 0, errors: 0 });
    expect(classifier.calls).toHaveLength(4);
    expect(await StatusEvent.countDocuments()).toBe(3);
    expect(await ProcessedEmail.countDocuments()).toBe(4);

    expect(gmail.state.queries[0]).toBe(`${SEARCH_TERMS} newer_than:180d -category:promotions -category:social`);
    expect(gmail.state.queries[1]).toMatch(/ after:\d+ -category:promotions -category:social$/);
  });

  it('does not create a second event if a message was applied but not yet recorded', async () => {
    const { sync } = setup([SAMPLE.stripeConfirmation]);
    await sync.syncUser(jane._id);
    await ProcessedEmail.deleteMany({}); // simulate a crash between apply and record
    const stats = await sync.syncUser(jane._id);
    expect(stats).toMatchObject({ created: 0, updated: 0, skipped: 1 });
    expect(await StatusEvent.countDocuments({ gmailMessageId: 'msg-stripe-applied' })).toBe(1);
  });

  it('counts each synced email once in the applications list, even after repeat syncs', async () => {
    const { sync } = setup(allSamples());
    await sync.syncUser(jane._id);
    await sync.syncUser(jane._id);
    await ProcessedEmail.deleteMany({});
    await sync.syncUser(jane._id);

    const res = await request(createApp({ gmailSync: sync })).get('/api/applications?sort=company').set('Cookie', `session=${signSession(jane._id)}`);
    expect(res.body.items.map((a) => [a.company, a.emailCount])).toEqual([
      ['Globex Corporation', 1],
      ['Stripe', 2],
    ]);
  });
});

describe('matching and status progression', () => {
  const acmeEmail = (id, status, date, role = 'SRE') =>
    gmailMessage({ id, from: 'Acme <jobs@acme.com>', subject: `Acme ${status}`, date, text: `ACME-${id}` });
  const acmeClassification = (id, status, role = 'SRE') => ({
    [`ACME-${id}`]: { is_job_application: true, company: 'ACME', role, status, summary: `Acme ${status}` },
  });

  it('never moves a manually set status backward, but records the email', async () => {
    const manual = await Application.create({ userId: jane._id, company: 'Acme', role: 'sre', status: 'Interview', origin: 'manual' });
    const { sync } = setup([acmeEmail('a1', 'Applied', '2026-11-01')], { classifications: acmeClassification('a1', 'Applied') });

    expect(await sync.syncUser(jane._id)).toMatchObject({ created: 0, updated: 1 });
    const app = await Application.findById(manual._id).lean();
    // The email is unread, so the application now needs review.
    expect(app).toMatchObject({ status: 'Interview', origin: 'manual', needsReview: true });
    expect(await StatusEvent.find({ applicationId: manual._id }).lean()).toEqual([
      expect.objectContaining({ status: 'Applied', source: 'gmail', gmailMessageId: 'a1' }),
    ]);
  });

  it('advances a manual status when the email shows a later stage', async () => {
    const manual = await Application.create({ userId: jane._id, company: 'Acme', role: 'SRE', status: 'Interview' });
    const { sync } = setup([acmeEmail('a2', 'Offer', '2026-11-05')], { classifications: acmeClassification('a2', 'Offer') });
    await sync.syncUser(jane._id);
    expect((await Application.findById(manual._id).lean()).status).toBe('Offer');
  });

  it('keeps the first terminal status (Withdrawn is not replaced by Rejected)', async () => {
    const manual = await Application.create({ userId: jane._id, company: 'Acme', role: 'SRE', status: 'Withdrawn' });
    const { sync } = setup([acmeEmail('a3', 'Rejected', '2026-11-05')], { classifications: acmeClassification('a3', 'Rejected') });
    await sync.syncUser(jane._id);
    expect((await Application.findById(manual._id).lean()).status).toBe('Withdrawn');
  });

  it('matches a role-less rejection to the most recently updated open application', async () => {
    const older = await Application.create({ userId: jane._id, company: 'Acme', role: 'SRE', status: 'Applied', updatedAt: new Date('2026-01-01') });
    const newer = await Application.create({ userId: jane._id, company: 'acme', role: 'Platform', status: 'Interview' });
    await Application.create({ userId: jane._id, company: 'Acme', role: 'Old', status: 'Rejected' });
    const { sync } = setup([acmeEmail('a4', 'Rejected', '2026-11-05')], {
      classifications: acmeClassification('a4', 'Rejected', null),
    });

    await sync.syncUser(jane._id);
    expect((await Application.findById(newer._id).lean()).status).toBe('Rejected');
    expect((await Application.findById(older._id).lean()).status).toBe('Applied');
  });

  it('fills in the role of an open application that had none', async () => {
    const roleless = await Application.create({ userId: jane._id, company: 'Acme', role: '', status: 'Applied', origin: 'gmail' });
    const { sync } = setup([acmeEmail('a5', 'Interview', '2026-11-05')], {
      classifications: acmeClassification('a5', 'Interview', 'Data Engineer'),
    });
    await sync.syncUser(jane._id);
    expect(await Application.findById(roleless._id).lean()).toMatchObject({ role: 'Data Engineer', status: 'Interview' });
  });

  it("only matches the syncing user's applications", async () => {
    const bobs = await Application.create({ userId: bob._id, company: 'Stripe', role: 'Backend Engineer', status: 'Interview' });
    const { sync } = setup([SAMPLE.stripeConfirmation]);
    expect(await sync.syncUser(jane._id)).toMatchObject({ created: 1, updated: 0 });

    expect(await Application.findById(bobs._id).lean()).toMatchObject({ status: 'Interview' });
    expect(await StatusEvent.countDocuments({ applicationId: bobs._id })).toBe(0);
    expect(await Application.countDocuments({ userId: jane._id, company: 'Stripe' })).toBe(1);
  });
});

describe('errors', () => {
  it('records emails the classifier fails on as "error" and keeps going', async () => {
    const broken = () => {
      throw new Error('cannot classify');
    };
    const { sync } = setup(allSamples(), { overrides: { 'BODY-MARKER-GLOBEX': broken } });
    const stats = await sync.syncUser(jane._id);

    expect(stats).toMatchObject({ newEmails: 4, created: 1, updated: 1, skipped: 1, errors: 1 });
    expect((await ProcessedEmail.findOne({ gmailMessageId: 'msg-workday-globex' }).lean()).result).toBe('error');
    expect((await User.findById(jane._id).lean()).lastSyncedAt).toBeInstanceOf(Date);
  });

  it('leaves messages Gmail failed to return unrecorded so the next sync retries them', async () => {
    const gmail = fakeGmail([SAMPLE.stripeConfirmation, SAMPLE.workdayGlobex]);
    const flaky = (token) => {
      const client = gmail.factory(token);
      return {
        ...client,
        getMessage: async (id) => {
          if (id === 'msg-workday-globex') throw Object.assign(new Error('backend error'), { status: 503 });
          return client.getMessage(id);
        },
      };
    };
    const first = createGmailSync({ createGmail: flaky, classifier: fakeClassifier() });
    expect(await first.syncUser(jane._id)).toMatchObject({ created: 1, errors: 1 });
    expect(await ProcessedEmail.exists({ gmailMessageId: 'msg-workday-globex' })).toBeNull();
    expect((await User.findById(jane._id).lean()).lastSyncedAt).toBeNull(); // window not advanced

    const second = setup([SAMPLE.stripeConfirmation, SAMPLE.workdayGlobex]);
    expect(await second.sync.syncUser(jane._id)).toMatchObject({ newEmails: 1, created: 1, errors: 0 });
    expect(second.gmail.state.queries[0]).toMatch(/newer_than:180d/);
  });

  it('disconnects Gmail when Google reports the token is revoked', async () => {
    const sync = createGmailSync({
      createGmail: () => ({
        listMessageIds: async () => {
          throw new GmailAuthError();
        },
      }),
      classifier: { classify: async () => ({}) },
    });

    await expect(sync.syncUser(jane._id)).rejects.toMatchObject({ code: 'GMAIL_REAUTH_REQUIRED', status: 409 });
    const user = await User.findById(jane._id).select('+encryptedRefreshToken').lean();
    expect(user).toMatchObject({ gmailConnected: false, syncInProgress: false });
    expect(user.encryptedRefreshToken).toBeUndefined();
    expect(user.lastSyncResult.error).toMatch(/Reconnect Gmail/);
  });

  it("explains an OAuth client mismatch and keeps the token (it belongs to another server's client)", async () => {
    const sync = createGmailSync({
      createGmail: () => ({
        listMessageIds: async () => {
          throw new GmailClientMismatchError();
        },
      }),
      classifier: { classify: async () => ({}) },
    });

    await expect(sync.syncUser(jane._id)).rejects.toMatchObject({ code: 'GMAIL_CLIENT_MISMATCH', status: 503 });
    const user = await User.findById(jane._id).select('+encryptedRefreshToken').lean();
    expect(user).toMatchObject({ gmailConnected: true, syncInProgress: false });
    expect(user.encryptedRefreshToken).toBeTruthy();
    expect(user.lastSyncResult.error).toMatch(/GOOGLE_CLIENT_ID/);
  });

  it('refuses to sync when Gmail is not connected', async () => {
    await User.updateOne({ _id: jane._id }, { gmailConnected: false });
    const { sync } = setup([]);
    await expect(sync.syncUser(jane._id)).rejects.toMatchObject({ code: 'GMAIL_NOT_CONNECTED' });
  });
});

describe('sync lock', () => {
  it('rejects a second concurrent sync for the same user', async () => {
    const { sync } = setup([SAMPLE.stripeConfirmation], { listDelayMs: 150 });
    const results = await Promise.allSettled([sync.syncUser(jane._id), sync.syncUser(jane._id)]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected').reason).toMatchObject({ code: 'SYNC_IN_PROGRESS', status: 409 });
    expect(await Application.countDocuments()).toBe(1);
    expect((await User.findById(jane._id).lean()).syncInProgress).toBe(false);
  });

  it('takes over a lock abandoned by a crashed sync', async () => {
    await User.updateOne({ _id: jane._id }, { syncInProgress: true, syncLockedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) });
    const { sync } = setup([SAMPLE.stripeConfirmation]);
    await expect(sync.syncUser(jane._id)).resolves.toMatchObject({ created: 1 });
  });

  it('does not steal a recent lock', async () => {
    await User.updateOne({ _id: jane._id }, { syncInProgress: true, syncLockedAt: new Date() });
    const { sync } = setup([SAMPLE.stripeConfirmation]);
    await expect(sync.syncUser(jane._id)).rejects.toMatchObject({ code: 'SYNC_IN_PROGRESS' });
  });
});

describe('syncAllUsers (scheduled)', () => {
  it('syncs every connected user and isolates failures', async () => {
    await User.create({ googleId: 'g-off', email: 'off@example.com', gmailConnected: false });
    const { sync } = setup([SAMPLE.stripeConfirmation]);
    const summary = await sync.syncAllUsers();
    expect(summary).toEqual({ users: 2, succeeded: 2, failed: 0 });
    expect(await Application.countDocuments({ userId: jane._id })).toBe(1);
    expect(await Application.countDocuments({ userId: bob._id })).toBe(1);
    expect((await User.findById(bob._id).lean()).lastSyncResult.trigger).toBe('scheduled');
  });
});

describe('sync API', () => {
  const cookie = (user) => `session=${signSession(user._id)}`;

  it('POST /api/sync/gmail runs a sync and returns the counts', async () => {
    const { sync } = setup(allSamples());
    const app = createApp({ gmailSync: sync });
    const res = await request(app).post('/api/sync/gmail').set('Origin', ORIGIN).set('Cookie', cookie(jane));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ scanned: 4, newEmails: 4, created: 2, updated: 1, skipped: 1, errors: 0 });

    const status = await request(app).get('/api/sync/status').set('Cookie', cookie(jane));
    expect(status.body).toMatchObject({
      gmailConnected: true,
      syncInProgress: false,
      lastSyncResult: { created: 2, error: null, trigger: 'manual' },
    });
    expect(status.body.lastSyncedAt).toBeTruthy();
  });

  it('requires authentication and a same-origin request', async () => {
    const app = createApp({ gmailSync: setup([]).sync });
    expect((await request(app).post('/api/sync/gmail').set('Origin', ORIGIN)).status).toBe(401);
    expect((await request(app).get('/api/sync/status')).status).toBe(401);
    expect((await request(app).post('/api/sync/gmail').set('Cookie', cookie(jane))).status).toBe(403);
  });

  it('returns 409 while a sync is already running', async () => {
    await User.updateOne({ _id: jane._id }, { syncInProgress: true, syncLockedAt: new Date() });
    const app = createApp({ gmailSync: setup([]).sync });
    const res = await request(app).post('/api/sync/gmail').set('Origin', ORIGIN).set('Cookie', cookie(jane));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SYNC_IN_PROGRESS');
  });

  it('classifies with the keyword rules by default', async () => {
    const app = createApp({ gmailSync: createGmailSync({ createGmail: fakeGmail(allSamples()).factory }) });
    const res = await request(app).post('/api/sync/gmail').set('Origin', ORIGIN).set('Cookie', cookie(jane));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ newEmails: 4, created: 2, updated: 1, skipped: 1, errors: 0 });

    const apps = await Application.find({ userId: jane._id }).sort({ company: 1 }).lean();
    expect(apps.map((a) => [a.company, a.role, a.status])).toEqual([
      ['Globex Corporation', 'Data Analyst', 'Applied'],
      ['Stripe', 'Backend Engineer', 'Rejected'],
    ]);
    expect((await User.findById(jane._id).lean()).syncInProgress).toBe(false);
  });

  it('explains a disabled Gmail API and releases the lock', async () => {
    const factory = () => ({
      listMessageIds: async () => {
        throw new GmailApiDisabledError('Gmail API has not been used in project 123 before or it is disabled.');
      },
      getMessage: async () => ({}),
    });
    const app = createApp({ gmailSync: createGmailSync({ createGmail: factory, classifier: { classify: async () => ({}) } }) });
    const res = await request(app).post('/api/sync/gmail').set('Origin', ORIGIN).set('Cookie', cookie(jane));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('GMAIL_API_DISABLED');
    expect(res.body.error.message).toMatch(/Gmail API is not enabled/);
    const stored = await User.findById(jane._id).lean();
    expect(stored).toMatchObject({ syncInProgress: false, gmailConnected: true });
    expect(stored.lastSyncResult.error).toMatch(/Gmail API is not enabled/);
  });

  it('rate-limits manual syncs', async () => {
    const app = createApp({ gmailSync: setup([]).sync, limits: { sync: 1 } });
    const send = () => request(app).post('/api/sync/gmail').set('Origin', ORIGIN).set('Cookie', cookie(jane));
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(429);
  });
});

describe('Gmail read state and Needs review', () => {
  const read = (message) => ({ ...message, labelIds: ['INBOX'] });
  const flags = async () =>
    Object.fromEntries((await Application.find({ userId: jane._id }).lean()).map((a) => [a.company, a.needsReview]));

  it('creates applications from read emails without Needs review, and from unread ones with it', async () => {
    const unlabelled = { ...SAMPLE.workdayGlobex, labelIds: undefined }; // archived, read, no labels
    const { sync } = setup([SAMPLE.stripeConfirmation, unlabelled]);
    await sync.syncUser(jane._id);
    expect(await flags()).toEqual({ Stripe: true, 'Globex Corporation': false });
  });

  it('clears the flag once every linked email is read, without touching updatedAt', async () => {
    const { gmail, sync } = setup([SAMPLE.stripeConfirmation, SAMPLE.stripeRejectionNoRole]);
    await sync.syncUser(jane._id);
    const before = await Application.findOne({ company: 'Stripe' }).lean();

    gmail.markRead('msg-stripe-applied');
    await sync.syncUser(jane._id);
    expect(await flags()).toEqual({ Stripe: true }); // the rejection is still unread

    gmail.markRead('msg-stripe-rejected');
    await sync.syncUser(jane._id);
    expect(await flags()).toEqual({ Stripe: false });
    const after = await Application.findOne({ company: 'Stripe' }).lean();
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });

  it('flags an application again when its email is marked unread in Gmail, even after Mark reviewed', async () => {
    const { gmail, sync } = setup([read(SAMPLE.stripeConfirmation)]);
    await sync.syncUser(jane._id);
    expect(await flags()).toEqual({ Stripe: false });

    gmail.markUnread('msg-stripe-applied');
    await sync.syncUser(jane._id);
    expect(await flags()).toEqual({ Stripe: true });

    // Gmail is the source of truth: reviewing in the app lasts until the next sync.
    await Application.updateOne({ company: 'Stripe' }, { needsReview: false });
    await sync.syncUser(jane._id);
    expect(await flags()).toEqual({ Stripe: true });
  });

  it("counts an unread reply in the same conversation, like Gmail's inbox", async () => {
    const reply = gmailMessage({
      id: 'msg-stripe-reply',
      threadId: 'thread-msg-stripe-applied',
      from: 'Stripe Recruiting <no-reply@stripe.com>',
      subject: 'Re: Thank you for applying to Stripe',
      date: '2026-10-05T09:00:00Z',
      text: 'A quick follow-up. NOT-A-JOB-EMAIL',
    });
    const { gmail, sync } = setup([read(SAMPLE.stripeConfirmation)]);
    await sync.syncUser(jane._id);
    expect(await flags()).toEqual({ Stripe: false });

    // The reply isn't found by the search, so it's never linked, but it makes the conversation unread.
    gmail.add(reply);
    const listOnly = createGmailSync({
      createGmail: (token) => ({ ...gmail.factory(token), listMessageIds: async () => ['msg-stripe-applied'] }),
      classifier: fakeClassifier(),
    });
    await listOnly.syncUser(jane._id);
    expect(await flags()).toEqual({ Stripe: true });
    expect(gmail.state.threadChecks).toContain('thread-msg-stripe-applied');
  });

  it('flags a manually added application when an unread email is matched to it', async () => {
    await Application.create({ userId: jane._id, company: 'Stripe', role: 'Backend Engineer', origin: 'manual' });
    const { sync } = setup([SAMPLE.stripeConfirmation]);
    await sync.syncUser(jane._id);
    expect(await flags()).toEqual({ Stripe: true });
  });

  it('leaves applications without Gmail emails alone', async () => {
    await Application.create([
      { userId: jane._id, company: 'Manual Co', role: 'Dev', origin: 'manual', needsReview: true },
      { userId: jane._id, company: 'Other Co', role: 'Dev', origin: 'manual', needsReview: false },
    ]);
    const { gmail, sync } = setup([]);
    await sync.syncUser(jane._id);
    expect(gmail.state.labelChecks).toEqual([]);
    expect(await flags()).toEqual({ 'Manual Co': true, 'Other Co': false });
  });

  it('keeps the flag when an email was deleted from Gmail, and the sync carries on', async () => {
    const { gmail, sync } = setup([SAMPLE.stripeConfirmation]);
    await sync.syncUser(jane._id);
    gmail.remove('msg-stripe-applied');
    gmail.add(SAMPLE.workdayGlobex);

    const stats = await sync.syncUser(jane._id);
    expect(stats).toMatchObject({ created: 1, errors: 0 });
    expect(await flags()).toEqual({ Stripe: true, 'Globex Corporation': true });
  });

  it('stops the sync when Gmail access is revoked during the check', async () => {
    const { gmail, sync } = setup([SAMPLE.stripeConfirmation]);
    await sync.syncUser(jane._id);
    const revoked = createGmailSync({
      createGmail: (token) => ({
        ...gmail.factory(token),
        getMessageLabels: async () => {
          throw new GmailAuthError();
        },
      }),
      classifier: fakeClassifier(),
    });
    await expect(revoked.syncUser(jane._id)).rejects.toMatchObject({ code: 'GMAIL_REAUTH_REQUIRED' });
    expect(await flags()).toEqual({ Stripe: true });
  });
});
