import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { decrypt, encrypt } from '../src/services/crypto.js';
import { GMAIL_READONLY_SCOPE, GOOGLE_SCOPES, googleAuth as realGoogleAuth } from '../src/services/googleAuth.js';
import { signSession } from '../src/services/session.js';
import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memoryDb.js';

const CLIENT = 'http://localhost:5173';
const REFRESH_TOKEN = '1//refresh-token-from-google';

const profile = (overrides = {}) => ({
  googleId: 'google-123',
  email: 'jane@example.com',
  emailVerified: true,
  name: 'Jane Doe',
  avatar: 'https://lh3.googleusercontent.com/a/jane',
  ...overrides,
});

function fakeGoogle() {
  return {
    getAuthUrl: jest.fn((state) => realGoogleAuth.getAuthUrl(state)), // pure URL building, no network
    exchangeCode: jest.fn(async () => ({
      profile: profile(),
      refreshToken: REFRESH_TOKEN,
      grantedScopes: [...GOOGLE_SCOPES],
    })),
    revokeToken: jest.fn(async () => {}),
  };
}

const cookieFor = (user) => `session=${signSession(user._id)}`;

/** Runs GET /api/auth/google then the callback with a matching state. */
async function login(app) {
  const start = await request(app).get('/api/auth/google');
  const stateCookie = start.headers['set-cookie'].find((c) => c.startsWith('oauth_state='));
  const state = stateCookie.split(';')[0].split('=')[1];
  return request(app)
    .get('/api/auth/google/callback')
    .query({ code: 'auth-code', state })
    .set('Cookie', `oauth_state=${state}`);
}

const sessionCookieFrom = (res) => res.headers['set-cookie']?.find((c) => c.startsWith('session='));

let google;
let app;

beforeAll(startMemoryDb, 120_000);
afterAll(stopMemoryDb);
beforeEach(async () => {
  await clearMemoryDb();
  google = fakeGoogle();
  app = createApp({ googleAuth: google });
});

describe('GET /api/auth/google', () => {
  it('redirects to Google with read-only Gmail scope, offline access, consent and state', async () => {
    const res = await request(app).get('/api/auth/google');
    expect(res.status).toBe(302);

    const url = new URL(res.headers.location);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('scope').split(' ').sort()).toEqual(
      ['email', 'openid', 'profile', GMAIL_READONLY_SCOPE].sort(),
    );
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('redirect_uri')).toBe(process.env.GOOGLE_REDIRECT_URI);

    const stateCookie = res.headers['set-cookie'].find((c) => c.startsWith('oauth_state='));
    expect(stateCookie).toMatch(/HttpOnly/);
    expect(stateCookie).toMatch(/SameSite=Lax/);
    expect(stateCookie).toContain(`oauth_state=${url.searchParams.get('state')}`);
  });

  it('never requests send, modify or delete Gmail scopes', () => {
    expect(GOOGLE_SCOPES.filter((s) => s.includes('gmail'))).toEqual([GMAIL_READONLY_SCOPE]);
  });
});

describe('GET /api/auth/google/callback', () => {
  it('creates the user, stores only the encrypted refresh token and sets a session cookie', async () => {
    const res = await login(app);

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`${CLIENT}/board`);
    expect(google.exchangeCode).toHaveBeenCalledWith('auth-code');

    const cookie = sessionCookieFrom(res);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/);

    const user = await User.findOne({ googleId: 'google-123' }).select('+encryptedRefreshToken').lean();
    expect(user).toMatchObject({ email: 'jane@example.com', name: 'Jane Doe', gmailConnected: true });
    expect(user.encryptedRefreshToken).not.toContain(REFRESH_TOKEN);
    expect(decrypt(user.encryptedRefreshToken)).toBe(REFRESH_TOKEN);
  });

  it('updates the existing user on re-login and keeps the token if Google sends none', async () => {
    await login(app);
    google.exchangeCode.mockResolvedValueOnce({
      profile: profile({ name: 'Jane Renamed' }),
      refreshToken: null,
      grantedScopes: [...GOOGLE_SCOPES],
    });
    await login(app);

    const users = await User.find().select('+encryptedRefreshToken').lean();
    expect(users).toHaveLength(1);
    expect(users[0].name).toBe('Jane Renamed');
    expect(decrypt(users[0].encryptedRefreshToken)).toBe(REFRESH_TOKEN);
  });

  it('signs in but leaves Gmail disconnected when the Gmail scope is not granted', async () => {
    google.exchangeCode.mockResolvedValueOnce({
      profile: profile(),
      refreshToken: REFRESH_TOKEN,
      grantedScopes: ['openid', 'email', 'profile'],
    });
    const res = await login(app);

    expect(res.headers.location).toBe(`${CLIENT}/board?gmail=denied`);
    expect(sessionCookieFrom(res)).toBeDefined();
    const user = await User.findOne().select('+encryptedRefreshToken').lean();
    expect(user.gmailConnected).toBe(false);
    expect(user.encryptedRefreshToken).toBeUndefined();
  });

  it('rejects a missing or mismatched state (CSRF) without exchanging the code', async () => {
    const res = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'auth-code', state: 'attacker-state' })
      .set('Cookie', 'oauth_state=real-state-value');

    expect(res.headers.location).toBe(`${CLIENT}/login?error=invalid_state`);
    expect(google.exchangeCode).not.toHaveBeenCalled();
    expect(sessionCookieFrom(res)).toBeUndefined();
  });

  it('redirects with access_denied when the user cancels on Google', async () => {
    const res = await request(app).get('/api/auth/google/callback').query({ error: 'access_denied' });
    expect(res.headers.location).toBe(`${CLIENT}/login?error=access_denied`);
  });

  it('redirects with oauth_failed when the code exchange fails', async () => {
    google.exchangeCode.mockRejectedValueOnce(new Error('invalid_grant'));
    const res = await login(app);
    expect(res.headers.location).toBe(`${CLIENT}/login?error=oauth_failed`);
    expect(await User.countDocuments()).toBe(0);
  });

  it('refuses accounts whose email Google has not verified', async () => {
    google.exchangeCode.mockResolvedValueOnce({
      profile: profile({ emailVerified: false }),
      refreshToken: REFRESH_TOKEN,
      grantedScopes: [...GOOGLE_SCOPES],
    });
    const res = await login(app);
    expect(res.headers.location).toBe(`${CLIENT}/login?error=email_unverified`);
  });
});

describe('GET /api/auth/me', () => {
  it('returns 401 without a session', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('returns the public user and never any token material', async () => {
    const loginRes = await login(app);
    const res = await request(app).get('/api/auth/me').set('Cookie', sessionCookieFrom(loginRes).split(';')[0]);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      email: 'jane@example.com',
      name: 'Jane Doe',
      gmailConnected: true,
      settings: { followUpDays: 14 },
    });
    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/refresh/i);
    expect(raw).not.toContain(REFRESH_TOKEN);
    expect(raw).not.toContain('googleId');
  });

  it.each([
    ['a tampered token', (t) => `${t.slice(0, -2)}xx`],
    ['a token signed with another secret', () => jwt.sign({ sub: 'x' }, 'other-secret', { issuer: 'job-application-tracker' })],
    ['an unsigned (alg=none) token', () => jwt.sign({}, null, { algorithm: 'none', subject: 'x' })],
  ])('rejects %s', async (_label, mutate) => {
    const user = await User.create({ googleId: 'g', email: 'a@b.co' });
    const token = mutate(signSession(user._id));
    const res = await request(app).get('/api/auth/me').set('Cookie', `session=${token}`);
    expect(res.status).toBe(401);
  });

  it('rejects a valid session for a user that no longer exists', async () => {
    const user = await User.create({ googleId: 'g', email: 'a@b.co' });
    const cookie = cookieFor(user);
    await User.deleteOne({ _id: user._id });
    const res = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('clears the session cookie', async () => {
    const res = await request(app).post('/api/auth/logout').set('Origin', CLIENT);
    expect(res.status).toBe(204);
    const cookie = sessionCookieFrom(res);
    expect(cookie).toMatch(/session=;/);
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('is blocked from a foreign origin (CSRF)', async () => {
    const res = await request(app).post('/api/auth/logout').set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('is blocked when no Origin or Referer is sent', async () => {
    const res = await request(app).post('/api/auth/logout');
    expect(res.status).toBe(403);
  });

  it('accepts a same-origin Referer when Origin is absent', async () => {
    const res = await request(app).post('/api/auth/logout').set('Referer', `${CLIENT}/settings`);
    expect(res.status).toBe(204);
  });
});

describe('DELETE /api/auth/gmail', () => {
  async function connectedUser() {
    return User.create({
      googleId: 'google-123',
      email: 'jane@example.com',
      encryptedRefreshToken: encrypt(REFRESH_TOKEN),
      gmailConnected: true,
    });
  }

  it('requires authentication', async () => {
    const res = await request(app).delete('/api/auth/gmail').set('Origin', CLIENT);
    expect(res.status).toBe(401);
  });

  it('revokes the decrypted token at Google and removes it', async () => {
    const user = await connectedUser();
    const res = await request(app).delete('/api/auth/gmail').set('Origin', CLIENT).set('Cookie', cookieFor(user));

    expect(res.status).toBe(200);
    expect(res.body.user.gmailConnected).toBe(false);
    expect(google.revokeToken).toHaveBeenCalledWith(REFRESH_TOKEN);

    const stored = await User.findById(user._id).select('+encryptedRefreshToken').lean();
    expect(stored.encryptedRefreshToken).toBeUndefined();
    expect(stored.gmailConnected).toBe(false);
  });

  it('still forgets the token if Google revocation fails', async () => {
    const user = await connectedUser();
    google.revokeToken.mockRejectedValueOnce(new Error('invalid_token'));
    const res = await request(app).delete('/api/auth/gmail').set('Origin', CLIENT).set('Cookie', cookieFor(user));

    expect(res.status).toBe(200);
    const stored = await User.findById(user._id).select('+encryptedRefreshToken').lean();
    expect(stored.encryptedRefreshToken).toBeUndefined();
  });

  it("only affects the signed-in user's account", async () => {
    const jane = await connectedUser();
    const bob = await User.create({
      googleId: 'google-456',
      email: 'bob@example.com',
      encryptedRefreshToken: encrypt('bob-token'),
      gmailConnected: true,
    });

    await request(app).delete('/api/auth/gmail').set('Origin', CLIENT).set('Cookie', cookieFor(jane));

    const storedBob = await User.findById(bob._id).select('+encryptedRefreshToken').lean();
    expect(storedBob.gmailConnected).toBe(true);
    expect(decrypt(storedBob.encryptedRefreshToken)).toBe('bob-token');
    expect(google.revokeToken).not.toHaveBeenCalledWith('bob-token');
  });
});

describe('rate limiting', () => {
  it('limits the OAuth routes', async () => {
    const limited = createApp({ googleAuth: google, limits: { auth: 2 } });
    await request(limited).get('/api/auth/google');
    await request(limited).get('/api/auth/google');
    const res = await request(limited).get('/api/auth/google');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});
