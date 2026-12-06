import request from 'supertest';
import { createApp } from '../src/app.js';
import { Application } from '../src/models/Application.js';
import { ProcessedEmail } from '../src/models/ProcessedEmail.js';
import { StatusEvent } from '../src/models/StatusEvent.js';
import { User } from '../src/models/User.js';
import { encrypt } from '../src/services/crypto.js';
import { createEmailViewer } from '../src/services/emailViewer.js';
import {
  GmailApiDisabledError,
  GmailAuthError,
  GmailClientMismatchError,
  GmailMessageNotFoundError,
  toGmailError,
} from '../src/services/gmailClient.js';
import { MAX_VIEW_CHARS } from '../src/services/gmailParser.js';
import { signSession } from '../src/services/session.js';
import { SAMPLE, fakeGmail, gmailMessage } from './helpers/gmailFixtures.js';
import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memoryDb.js';

let jane;
let bob;
let janeApp;
let gmailEvent;

const cookie = (user) => `session=${signSession(user._id)}`;
const url = (appId, eventId) => `/api/applications/${appId}/events/${eventId}/email`;

/** App whose email viewer reads from an in-memory mailbox (or a custom Gmail factory). */
function makeApp({ messages = [SAMPLE.stripeConfirmation], createGmail, limits } = {}) {
  const gmail = fakeGmail(messages);
  const app = createApp({ emailViewer: createEmailViewer({ createGmail: createGmail ?? gmail.factory }), limits });
  return { app, gmail };
}

const view = (app, user, appId, eventId) => request(app).get(url(appId, eventId)).set('Cookie', cookie(user));

beforeAll(startMemoryDb, 120_000);
afterAll(stopMemoryDb);
beforeEach(async () => {
  await clearMemoryDb();
  [jane, bob] = await User.create([
    { googleId: 'g-jane', email: 'jane@example.com', gmailConnected: true, encryptedRefreshToken: encrypt('jane-token') },
    { googleId: 'g-bob', email: 'bob@example.com', gmailConnected: true, encryptedRefreshToken: encrypt('bob-token') },
  ]);
  janeApp = await Application.create({ userId: jane._id, company: 'Stripe', role: 'Backend Engineer', origin: 'gmail' });
  gmailEvent = await StatusEvent.create({
    userId: jane._id,
    applicationId: janeApp._id,
    status: 'Applied',
    source: 'gmail',
    gmailMessageId: 'msg-stripe-applied',
    subject: 'Thank you for applying to Stripe',
  });
});

describe('GET /api/applications/:id/events/:eventId/email', () => {
  it('returns the full email live from Gmail and stores nothing', async () => {
    const { app, gmail } = makeApp();
    const before = await Promise.all([Application.countDocuments(), StatusEvent.countDocuments(), ProcessedEmail.countDocuments()]);

    const res = await view(app, jane, janeApp._id, gmailEvent._id);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.email).toMatchObject({
      from: 'Stripe Recruiting <no-reply@stripe.com>',
      subject: 'Thank you for applying to Stripe',
      date: '2026-10-02T09:00:00.000Z',
      truncated: false,
      gmailUrl: 'https://mail.google.com/mail/?authuser=jane%40example.com#all/msg-stripe-applied',
    });
    expect(res.body.email.body).toContain('BODY-MARKER-STRIPE-1');
    expect(gmail.state.tokens).toEqual(['jane-token']);
    expect(gmail.state.fetched).toEqual(['msg-stripe-applied']);

    const after = await Promise.all([Application.countDocuments(), StatusEvent.countDocuments(), ProcessedEmail.countDocuments()]);
    expect(after).toEqual(before);
    const everything = JSON.stringify([await Application.find().lean(), await StatusEvent.find().lean(), await User.find().lean()]);
    expect(everything).not.toContain('BODY-MARKER-STRIPE-1');
  });

  it('includes the To header and strips HTML bodies to text', async () => {
    const message = structuredClone(SAMPLE.workdayGlobex);
    message.payload.headers.push({ name: 'To', value: 'jane@example.com' });
    await StatusEvent.updateOne({ _id: gmailEvent._id }, { gmailMessageId: message.id });
    const { app } = makeApp({ messages: [message] });

    const { body } = await view(app, jane, janeApp._id, gmailEvent._id);
    expect(body.email.to).toBe('jane@example.com');
    expect(body.email.body).toContain('Thank you for your interest in Globex Corporation.');
    expect(body.email.body).not.toMatch(/<|track\(\)/);
  });

  it(`caps bodies at ${MAX_VIEW_CHARS} characters and flags the truncation`, async () => {
    const long = gmailMessage({
      id: 'msg-stripe-applied',
      from: 'a@b.com',
      subject: 's',
      date: '2026-10-02T09:00:00Z',
      text: 'x'.repeat(MAX_VIEW_CHARS + 10),
    });
    const { app } = makeApp({ messages: [long] });
    const { body } = await view(app, jane, janeApp._id, gmailEvent._id);
    expect(body.email.body).toHaveLength(MAX_VIEW_CHARS);
    expect(body.email.truncated).toBe(true);
  });

  it("never reads another user's email, even with a valid event id", async () => {
    const { app, gmail } = makeApp();
    expect((await view(app, bob, janeApp._id, gmailEvent._id)).status).toBe(404);

    // Bob's own application paired with Jane's event.
    const bobsApp = await Application.create({ userId: bob._id, company: 'Stripe' });
    expect((await view(app, bob, bobsApp._id, gmailEvent._id)).status).toBe(404);
    expect(gmail.state.fetched).toEqual([]);
  });

  it('refuses an event that belongs to a different application of the same user', async () => {
    const other = await Application.create({ userId: jane._id, company: 'Globex' });
    const { app, gmail } = makeApp();
    const res = await view(app, jane, other._id, gmailEvent._id);
    expect(res.status).toBe(404);
    expect(gmail.state.fetched).toEqual([]);
  });

  it('refuses manual timeline entries', async () => {
    const manual = await StatusEvent.create({ userId: jane._id, applicationId: janeApp._id, status: 'Interview', source: 'manual' });
    const { app, gmail } = makeApp();
    const res = await view(app, jane, janeApp._id, manual._id);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('NO_EMAIL');
    expect(gmail.state.fetched).toEqual([]);
  });

  it('asks to connect Gmail when it is not connected', async () => {
    await User.updateOne({ _id: jane._id }, { gmailConnected: false, $unset: { encryptedRefreshToken: 1 } });
    const { app } = makeApp();
    const res = await view(app, jane, janeApp._id, gmailEvent._id);
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({ code: 'GMAIL_NOT_CONNECTED', message: 'Connect Gmail in Settings to view this email.' });
  });

  it('says so when the email was deleted from Gmail', async () => {
    const { app } = makeApp({ messages: [] });
    const res = await view(app, jane, janeApp._id, gmailEvent._id);
    expect(res.status).toBe(404);
    expect(res.body.error).toEqual({ code: 'EMAIL_NOT_FOUND', message: 'This email is no longer in your Gmail.' });
  });

  it('disconnects Gmail when Google reports the token is revoked', async () => {
    const createGmail = () => ({
      getMessage: async () => {
        throw new GmailAuthError();
      },
    });
    const { app } = makeApp({ createGmail });
    const res = await view(app, jane, janeApp._id, gmailEvent._id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('GMAIL_REAUTH_REQUIRED');

    const user = await User.findById(jane._id).select('+encryptedRefreshToken').lean();
    expect(user.gmailConnected).toBe(false);
    expect(user.encryptedRefreshToken).toBeUndefined();
  });

  it("explains an OAuth client mismatch without disconnecting Gmail", async () => {
    const createGmail = () => ({
      getMessage: async () => {
        throw new GmailClientMismatchError();
      },
    });
    const { app } = makeApp({ createGmail });
    const res = await view(app, jane, janeApp._id, gmailEvent._id);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('GMAIL_CLIENT_MISMATCH');
    expect(res.body.error.message).toMatch(/GOOGLE_CLIENT_ID/);

    const user = await User.findById(jane._id).select('+encryptedRefreshToken').lean();
    expect(user.gmailConnected).toBe(true);
    expect(user.encryptedRefreshToken).toBeTruthy();
  });

  it.each([
    ['a disabled Gmail API', new GmailApiDisabledError(), 503, 'GMAIL_API_DISABLED'],
    ['any other Gmail failure', new Error('boom'), 502, 'GMAIL_FETCH_FAILED'],
  ])('reports %s', async (_label, error, status, code) => {
    const createGmail = () => ({
      getMessage: async () => {
        throw error;
      },
    });
    const { app } = makeApp({ createGmail });
    const res = await view(app, jane, janeApp._id, gmailEvent._id);
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
    expect(res.body.error.message).not.toContain('boom');
  });

  it('requires a session and valid ids', async () => {
    const { app } = makeApp();
    expect((await request(app).get(url(janeApp._id, gmailEvent._id))).status).toBe(401);
    expect((await view(app, jane, janeApp._id, 'nope')).status).toBe(400);
  });

  it('rate-limits each user separately', async () => {
    const { app } = makeApp({ limits: { emailView: 2 } });
    expect((await view(app, jane, janeApp._id, gmailEvent._id)).status).toBe(200);
    expect((await view(app, jane, janeApp._id, gmailEvent._id)).status).toBe(200);
    const limited = await view(app, jane, janeApp._id, gmailEvent._id);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    // Bob is not affected by Jane's limit.
    expect((await view(app, bob, janeApp._id, gmailEvent._id)).status).toBe(404);
  });
});

describe('toGmailError', () => {
  /** Shaped like the gaxios error Google returns when refreshing a token. */
  const gaxios = (status, data, causeMessage) =>
    Object.assign(new Error(causeMessage ?? 'request failed'), {
      status,
      response: { status, data },
      ...(causeMessage && { cause: { message: causeMessage, code: status, status: 'Unauthorized' } }),
    });

  it('maps unauthorized_client to a client mismatch, from the body or the cause', () => {
    expect(toGmailError(gaxios(401, { error: 'unauthorized_client' }))).toBeInstanceOf(GmailClientMismatchError);
    const fromCause = Object.assign(new Error('Unauthorized'), { status: 401, cause: { message: 'unauthorized_client' } });
    expect(toGmailError(fromCause)).toBeInstanceOf(GmailClientMismatchError);
  });

  it('keeps the other mappings', () => {
    expect(toGmailError(gaxios(400, { error: 'invalid_grant' }))).toBeInstanceOf(GmailAuthError);
    expect(toGmailError(gaxios(404, {}))).toBeInstanceOf(GmailMessageNotFoundError);
    const other = gaxios(500, {});
    expect(toGmailError(other)).toBe(other);
  });
});
