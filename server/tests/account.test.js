import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Application } from '../src/models/Application.js';
import { ProcessedEmail } from '../src/models/ProcessedEmail.js';
import { StatusEvent } from '../src/models/StatusEvent.js';
import { User } from '../src/models/User.js';
import { encrypt } from '../src/services/crypto.js';
import { signSession } from '../src/services/session.js';
import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memoryDb.js';

const ORIGIN = 'http://localhost:5173';
const JANE_TOKEN = '1//jane-refresh-token';

let google;
let app;
let jane;
let bob;

const cookie = (user) => `session=${signSession(user._id)}`;
const patchSettings = (user, body) =>
  request(app).patch('/api/account/settings').set('Cookie', cookie(user)).set('Origin', ORIGIN).send(body);
const deleteAccount = (user, body = { confirm: 'DELETE' }) =>
  request(app).delete('/api/account').set('Cookie', cookie(user)).set('Origin', ORIGIN).send(body);

async function seedData(user, n = 2) {
  const apps = await Application.insertMany(
    Array.from({ length: n }, (_, i) => ({ userId: user._id, company: `Co ${i}`, role: 'Engineer' })),
  );
  await StatusEvent.insertMany(apps.map((a) => ({ applicationId: a._id, userId: user._id, status: 'Applied', source: 'manual' })));
  await ProcessedEmail.insertMany(apps.map((_a, i) => ({ userId: user._id, gmailMessageId: `m-${i}`, result: 'job' })));
}

beforeAll(startMemoryDb, 120_000);
afterAll(stopMemoryDb);
beforeEach(async () => {
  await clearMemoryDb();
  google = { getAuthUrl: jest.fn(), exchangeCode: jest.fn(), revokeToken: jest.fn(async () => {}) };
  app = createApp({ googleAuth: google });
  [jane, bob] = await User.create([
    { googleId: 'g-jane', email: 'jane@example.com', gmailConnected: true, encryptedRefreshToken: encrypt(JANE_TOKEN) },
    { googleId: 'g-bob', email: 'bob@example.com' },
  ]);
});

describe('PATCH /api/account/settings', () => {
  it('updates followUpDays and returns the public user', async () => {
    const res = await patchSettings(jane, { followUpDays: 21 });
    expect(res.status).toBe(200);
    expect(res.body.user.settings).toEqual({ followUpDays: 21 });
    expect(res.body.user).not.toHaveProperty('encryptedRefreshToken');
    expect((await User.findById(jane._id).lean()).settings.followUpDays).toBe(21);
  });

  it.each([[0], [366], [2.5], ['abc'], [undefined]])('rejects followUpDays=%p', async (followUpDays) => {
    const res = await patchSettings(jane, { followUpDays });
    expect(res.status).toBe(400);
    expect((await User.findById(jane._id).lean()).settings.followUpDays).toBe(14);
  });

  it('requires a session and a same-origin request', async () => {
    expect((await request(app).patch('/api/account/settings').set('Origin', ORIGIN).send({ followUpDays: 7 })).status).toBe(401);
    const foreign = await request(app)
      .patch('/api/account/settings')
      .set('Cookie', cookie(jane))
      .set('Origin', 'https://evil.example')
      .send({ followUpDays: 7 });
    expect(foreign.status).toBe(403);
  });
});

describe('DELETE /api/account', () => {
  it("revokes the Google token, deletes all of the user's documents and clears the session", async () => {
    await seedData(jane, 3);
    await seedData(bob, 2);

    const res = await deleteAccount(jane);
    expect(res.status).toBe(204);
    expect(google.revokeToken).toHaveBeenCalledWith(JANE_TOKEN);
    expect(res.headers['set-cookie'].join(';')).toMatch(/session=;/);

    expect(await User.exists({ _id: jane._id })).toBeNull();
    for (const Model of [Application, StatusEvent, ProcessedEmail]) {
      expect(await Model.countDocuments({ userId: jane._id })).toBe(0);
      expect(await Model.countDocuments({ userId: bob._id })).toBe(2);
    }
    // The old session no longer authenticates.
    expect((await request(app).get('/api/auth/me').set('Cookie', cookie(jane))).status).toBe(401);
  });

  it('still deletes everything when Google revocation fails', async () => {
    google.revokeToken.mockRejectedValueOnce(new Error('invalid_token'));
    await seedData(jane, 1);
    expect((await deleteAccount(jane)).status).toBe(204);
    expect(await User.exists({ _id: jane._id })).toBeNull();
    expect(await Application.countDocuments({ userId: jane._id })).toBe(0);
  });

  it('works for a user who never connected Gmail', async () => {
    expect((await deleteAccount(bob)).status).toBe(204);
    expect(google.revokeToken).not.toHaveBeenCalled();
    expect(await User.exists({ _id: bob._id })).toBeNull();
  });

  it('requires the confirmation word', async () => {
    for (const body of [{}, { confirm: 'delete' }, { confirm: 'yes' }]) {
      const res = await deleteAccount(jane, body);
      expect(res.status).toBe(400);
    }
    expect(await User.exists({ _id: jane._id })).not.toBeNull();
  });

  it('refuses while a sync is running, and proceeds once the lock is stale', async () => {
    await User.updateOne({ _id: jane._id }, { syncInProgress: true, syncLockedAt: new Date() });
    const res = await deleteAccount(jane);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SYNC_IN_PROGRESS');
    expect(await User.exists({ _id: jane._id })).not.toBeNull();

    await User.updateOne({ _id: jane._id }, { syncLockedAt: new Date(Date.now() - 60 * 60 * 1000) });
    expect((await deleteAccount(jane)).status).toBe(204);
  });

  it('requires a session and a same-origin request', async () => {
    expect((await request(app).delete('/api/account').set('Origin', ORIGIN).send({ confirm: 'DELETE' })).status).toBe(401);
    const foreign = await request(app)
      .delete('/api/account')
      .set('Cookie', cookie(jane))
      .set('Origin', 'https://evil.example')
      .send({ confirm: 'DELETE' });
    expect(foreign.status).toBe(403);
    expect(await User.exists({ _id: jane._id })).not.toBeNull();
  });
});
