import request from 'supertest';
import { createApp } from '../src/app.js';
import { Application } from '../src/models/Application.js';
import { StatusEvent } from '../src/models/StatusEvent.js';
import { User } from '../src/models/User.js';
import { signSession } from '../src/services/session.js';
import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memoryDb.js';

const ORIGIN = 'http://localhost:5173';
const app = createApp();

let jane;
let bob;

/** Supertest request with the user's session cookie and a same-origin header. */
const as = (user) => ({
  get: (url) => request(app).get(url).set('Cookie', `session=${signSession(user._id)}`),
  post: (url) => request(app).post(url).set('Cookie', `session=${signSession(user._id)}`).set('Origin', ORIGIN),
  patch: (url) => request(app).patch(url).set('Cookie', `session=${signSession(user._id)}`).set('Origin', ORIGIN),
  delete: (url) => request(app).delete(url).set('Cookie', `session=${signSession(user._id)}`).set('Origin', ORIGIN),
});

const valid = (overrides = {}) => ({
  company: 'Acme Corp',
  role: 'Backend Engineer',
  source: 'LinkedIn',
  appliedAt: '2026-11-02',
  ...overrides,
});

async function seed(user, docs) {
  return Application.insertMany(docs.map((d) => ({ role: 'Engineer', ...d, userId: user._id })));
}

beforeAll(startMemoryDb, 120_000);
afterAll(stopMemoryDb);
beforeEach(async () => {
  await clearMemoryDb();
  [jane, bob] = await User.create([
    { googleId: 'g-jane', email: 'jane@example.com' },
    { googleId: 'g-bob', email: 'bob@example.com' },
  ]);
});

describe('authentication', () => {
  it.each([
    ['get', '/api/applications'],
    ['post', '/api/applications'],
    ['get', '/api/applications/64b000000000000000000000'],
    ['patch', '/api/applications/64b000000000000000000000'],
    ['delete', '/api/applications/64b000000000000000000000'],
    ['get', '/api/applications/board'],
    ['patch', '/api/applications/64b000000000000000000000/status'],
    ['get', '/api/applications/64b000000000000000000000/events'],
  ])('%s %s requires a session', async (method, url) => {
    const res = await request(app)[method](url).set('Origin', ORIGIN);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/applications', () => {
  it('creates a manual application with defaults and an initial status event', async () => {
    const res = await as(jane).post('/api/applications').send(valid());

    expect(res.status).toBe(201);
    expect(res.body.application).toMatchObject({
      company: 'Acme Corp',
      role: 'Backend Engineer',
      source: 'LinkedIn',
      status: 'Applied',
      origin: 'manual',
      needsReview: false,
      tags: [],
      salary: { min: null, max: null, currency: '' },
      appliedAt: '2026-11-02T00:00:00.000Z',
    });

    const events = await StatusEvent.find({ applicationId: res.body.application.id }).lean();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ status: 'Applied', source: 'manual' });
    expect(events[0].userId.toString()).toBe(jane._id.toString());
  });

  it('ignores attempts to set userId, origin or needsReview', async () => {
    const res = await as(jane)
      .post('/api/applications')
      .send(valid({ userId: bob._id.toString(), origin: 'gmail', needsReview: true }));

    expect(res.status).toBe(201);
    const stored = await Application.findById(res.body.application.id).lean();
    expect(stored.userId.toString()).toBe(jane._id.toString());
    expect(stored.origin).toBe('manual');
    expect(stored.needsReview).toBe(false);
  });

  it('normalises salary, contact and tags', async () => {
    const res = await as(jane)
      .post('/api/applications')
      .send(
        valid({
          salary: { min: '5000', max: 7000, currency: 'sgd' },
          contact: { name: 'Pat', email: 'Pat@Acme.com' },
          tags: ['remote', 'Remote', ' fintech '],
          followUpAt: '',
        }),
      );

    expect(res.status).toBe(201);
    expect(res.body.application).toMatchObject({
      salary: { min: 5000, max: 7000, currency: 'SGD' },
      contact: { name: 'Pat', email: 'pat@acme.com' },
      tags: ['Remote', 'fintech'],
      followUpAt: null,
    });
  });

  it.each([
    ['missing company', { company: '' }],
    ['missing role', { role: undefined }],
    ['unknown status', { status: 'Ghosted' }],
    ['unknown source', { source: 'Craigslist' }],
    ['non-http job URL', { jobUrl: 'javascript:alert(1)' }],
    ['invalid contact email', { contact: { email: 'nope' } }],
    ['salary min above max', { salary: { min: 9000, max: 5000 } }],
    ['bad currency', { salary: { currency: 'DOLLARS' } }],
    ['invalid date', { appliedAt: 'not-a-date' }],
  ])('rejects %s with VALIDATION_ERROR', async (_label, overrides) => {
    const res = await as(jane).post('/api/applications').send(valid(overrides));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(await Application.countDocuments()).toBe(0);
  });

  it('is blocked from a foreign origin', async () => {
    const res = await as(jane).post('/api/applications').set('Origin', 'https://evil.example').send(valid());
    expect(res.status).toBe(403);
  });
});

describe('GET /api/applications', () => {
  beforeEach(async () => {
    await seed(jane, [
      { company: 'Acme', role: 'Backend Engineer', status: 'Applied', source: 'LinkedIn', appliedAt: new Date('2026-10-01') },
      { company: 'beta labs', role: 'Data Analyst', status: 'Interview', source: 'Indeed', appliedAt: new Date('2026-10-15') },
      { company: 'Cobalt', role: 'Frontend (React) Dev', status: 'Rejected', source: 'Referral', appliedAt: new Date('2026-11-01T18:30:00Z'), notes: 'met at meetup' },
      { company: 'Delta', role: 'Platform Engineer', status: 'Offer', source: 'LinkedIn', appliedAt: new Date('2026-11-20'), tags: ['remote'], needsReview: true, origin: 'gmail' },
    ]);
    await seed(bob, [{ company: 'Acme', role: "Bob's job", status: 'Applied', source: 'LinkedIn' }]);
  });

  const companies = (res) => res.body.items.map((a) => a.company);

  it("returns only the signed-in user's applications, newest applied first", async () => {
    const res = await as(jane).get('/api/applications');
    expect(res.status).toBe(200);
    expect(companies(res)).toEqual(['Delta', 'Cobalt', 'beta labs', 'Acme']);
    expect(res.body).toMatchObject({ page: 1, limit: 20, total: 4, totalPages: 1 });
    expect(JSON.stringify(res.body)).not.toContain("Bob's job");
  });

  it('filters by one or several statuses', async () => {
    expect(companies(await as(jane).get('/api/applications?status=Offer'))).toEqual(['Delta']);
    const multi = await as(jane).get('/api/applications?status=Applied,Interview&sort=company');
    expect(companies(multi)).toEqual(['Acme', 'beta labs']);
    const repeated = await as(jane).get('/api/applications?status=Applied&status=Rejected&sort=company');
    expect(companies(repeated)).toEqual(['Acme', 'Cobalt']);
  });

  it('filters by source and needsReview', async () => {
    expect(companies(await as(jane).get('/api/applications?source=LinkedIn&sort=company'))).toEqual(['Acme', 'Delta']);
    expect(companies(await as(jane).get('/api/applications?needsReview=true'))).toEqual(['Delta']);
  });

  it('searches company, role, notes and tags case-insensitively, treating regex characters literally', async () => {
    expect(companies(await as(jane).get('/api/applications?q=BETA'))).toEqual(['beta labs']);
    expect(companies(await as(jane).get('/api/applications?q=meetup'))).toEqual(['Cobalt']);
    expect(companies(await as(jane).get('/api/applications?q=remote'))).toEqual(['Delta']);
    expect(companies(await as(jane).get(`/api/applications?q=${encodeURIComponent('(React)')}`))).toEqual(['Cobalt']);
    expect(companies(await as(jane).get('/api/applications?q=.*'))).toEqual([]);
  });

  it('filters by an inclusive applied-date range', async () => {
    const res = await as(jane).get('/api/applications?from=2026-10-15&to=2026-11-01&sort=appliedAt');
    expect(companies(res)).toEqual(['beta labs', 'Cobalt']);
  });

  it('by default lists Needs review (unread) first, newest applied first within each group', async () => {
    await Application.updateOne({ userId: jane._id, company: 'Acme' }, { needsReview: true });
    const expected = ['Delta', 'Acme', 'Cobalt', 'beta labs'];
    expect(companies(await as(jane).get('/api/applications'))).toEqual(expected);
    expect(companies(await as(jane).get('/api/applications?sort=default'))).toEqual(expected);
    // An explicit sort, even the same column, is a plain sort.
    expect(companies(await as(jane).get('/api/applications?sort=-appliedAt'))).toEqual(['Delta', 'Cobalt', 'beta labs', 'Acme']);
  });

  it('sorts company case-insensitively and status by pipeline order', async () => {
    expect(companies(await as(jane).get('/api/applications?sort=company'))).toEqual(['Acme', 'beta labs', 'Cobalt', 'Delta']);
    expect(companies(await as(jane).get('/api/applications?sort=status'))).toEqual(['Acme', 'beta labs', 'Delta', 'Cobalt']);
    expect(companies(await as(jane).get('/api/applications?sort=-status'))).toEqual(['Cobalt', 'Delta', 'beta labs', 'Acme']);
  });

  describe('emailCount', () => {
    const gmailEvent = (application, n) => ({
      userId: application.userId,
      applicationId: application._id,
      status: application.status,
      source: 'gmail',
      gmailMessageId: `msg-${application.company}-${n}`,
    });

    beforeEach(async () => {
      const mine = Object.fromEntries((await Application.find({ userId: jane._id })).map((a) => [a.company, a]));
      const bobsAcme = await Application.findOne({ userId: bob._id });
      await StatusEvent.create([
        gmailEvent(mine['beta labs'], 1),
        gmailEvent(mine['beta labs'], 2),
        gmailEvent(mine.Delta, 1),
        // Manual events and other users' emails are not counted.
        { userId: jane._id, applicationId: mine.Delta._id, status: 'Offer', source: 'manual' },
        gmailEvent(bobsAcme, 1),
      ]);
    });

    const counts = (res) => res.body.items.map((a) => [a.company, a.emailCount]);

    it('counts the Gmail emails linked to each application, 0 for none', async () => {
      const res = await as(jane).get('/api/applications?sort=company');
      expect(counts(res)).toEqual([
        ['Acme', 0],
        ['beta labs', 2],
        ['Cobalt', 0],
        ['Delta', 1],
      ]);
    });

    it('sorts by email count in both directions, across pages', async () => {
      const desc = await as(jane).get('/api/applications?sort=-emailCount&limit=2');
      expect(counts(desc)).toEqual([
        ['beta labs', 2],
        ['Delta', 1],
      ]);
      const asc = await as(jane).get('/api/applications?sort=emailCount&limit=2&page=2');
      expect(counts(asc)).toEqual([
        ['Delta', 1],
        ['beta labs', 2],
      ]);
    });

    it('is left out of single-application responses', async () => {
      const [first] = (await as(jane).get('/api/applications')).body.items;
      const res = await as(jane).get(`/api/applications/${first.id}`);
      expect(res.body).not.toHaveProperty('emailCount');
    });
  });

  it('paginates', async () => {
    const page2 = await as(jane).get('/api/applications?sort=company&limit=3&page=2');
    expect(companies(page2)).toEqual(['Delta']);
    expect(page2.body).toMatchObject({ page: 2, limit: 3, total: 4, totalPages: 2 });
  });

  it('returns everything on one page with limit=all', async () => {
    const res = await as(jane).get('/api/applications?sort=company&limit=all');
    expect(companies(res)).toEqual(['Acme', 'beta labs', 'Cobalt', 'Delta']);
    expect(res.body).toMatchObject({ page: 1, limit: 1000, total: 4, totalPages: 1 });
  });

  it.each([
    ['unknown sort field', 'sort=userId'],
    ['limit above 100', 'limit=500'],
    ['invalid status filter', 'status=Ghosted'],
    ['from after to', 'from=2026-12-01&to=2026-01-01'],
  ])('rejects %s', async (_label, qs) => {
    const res = await as(jane).get(`/api/applications?${qs}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET/PATCH/DELETE /api/applications/:id', () => {
  let janesApp;

  beforeEach(async () => {
    const res = await as(jane).post('/api/applications').send(valid());
    janesApp = res.body.application;
  });

  it('reads an application', async () => {
    const res = await as(jane).get(`/api/applications/${janesApp.id}`);
    expect(res.status).toBe(200);
    expect(res.body.application.company).toBe('Acme Corp');
  });

  it('returns 400 for a malformed id', async () => {
    const res = await as(jane).get('/api/applications/not-an-id');
    expect(res.status).toBe(400);
  });

  it('updates fields without creating a status event when status is unchanged', async () => {
    const res = await as(jane).patch(`/api/applications/${janesApp.id}`).send({ notes: 'Follow up Monday', location: 'Remote' });
    expect(res.status).toBe(200);
    expect(res.body.application).toMatchObject({ notes: 'Follow up Monday', location: 'Remote', company: 'Acme Corp' });
    expect(await StatusEvent.countDocuments({ applicationId: janesApp.id })).toBe(1);
  });

  it('records a status event when status changes', async () => {
    await as(jane).patch(`/api/applications/${janesApp.id}`).send({ status: 'Interview' });
    await as(jane).patch(`/api/applications/${janesApp.id}`).send({ status: 'Interview', notes: 'same status' });

    const events = await StatusEvent.find({ applicationId: janesApp.id }).sort({ createdAt: 1 }).lean();
    expect(events.map((e) => e.status)).toEqual(['Applied', 'Interview']);
  });

  it('can clear needsReview', async () => {
    await Application.updateOne({ _id: janesApp.id }, { needsReview: true });
    const res = await as(jane).patch(`/api/applications/${janesApp.id}`).send({ needsReview: false });
    expect(res.body.application.needsReview).toBe(false);
  });

  it('rejects an empty or invalid update', async () => {
    expect((await as(jane).patch(`/api/applications/${janesApp.id}`).send({})).status).toBe(400);
    expect((await as(jane).patch(`/api/applications/${janesApp.id}`).send({ status: 'Hired' })).status).toBe(400);
    expect((await as(jane).patch(`/api/applications/${janesApp.id}`).send({ company: '' })).status).toBe(400);
  });

  it('deletes the application and its status events', async () => {
    const res = await as(jane).delete(`/api/applications/${janesApp.id}`);
    expect(res.status).toBe(204);
    expect(await Application.countDocuments()).toBe(0);
    expect(await StatusEvent.countDocuments()).toBe(0);
    expect((await as(jane).get(`/api/applications/${janesApp.id}`)).status).toBe(404);
  });

  describe("another user's application", () => {
    it('cannot be read', async () => {
      const res = await as(bob).get(`/api/applications/${janesApp.id}`);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('cannot be updated', async () => {
      const res = await as(bob).patch(`/api/applications/${janesApp.id}`).send({ status: 'Rejected', notes: 'hacked' });
      expect(res.status).toBe(404);
      const stored = await Application.findById(janesApp.id).lean();
      expect(stored).toMatchObject({ status: 'Applied', notes: '' });
      expect(await StatusEvent.countDocuments({ userId: bob._id })).toBe(0);
    });

    it('cannot be deleted', async () => {
      const res = await as(bob).delete(`/api/applications/${janesApp.id}`);
      expect(res.status).toBe(404);
      expect(await Application.countDocuments()).toBe(1);
      expect(await StatusEvent.countDocuments()).toBe(1);
    });
  });
});

describe('GET /api/applications/board', () => {
  it("returns all of the user's applications, most recently updated first", async () => {
    await seed(jane, [{ company: 'Old' }, { company: 'New' }]);
    await Application.updateOne({ company: 'New' }, { $set: { notes: 'touched' } });
    await seed(bob, [{ company: 'Bobs' }]);

    const res = await as(jane).get('/api/applications/board');
    expect(res.status).toBe(200);
    expect(res.body.truncated).toBe(false);
    expect(res.body.items.map((a) => a.company)).toEqual(['New', 'Old']);
  });
});

describe('PATCH /api/applications/:id/status', () => {
  let created;
  beforeEach(async () => {
    created = (await as(jane).post('/api/applications').send(valid())).body.application;
  });

  it('changes the status and records a manual status event', async () => {
    const res = await as(jane).patch(`/api/applications/${created.id}/status`).send({ status: 'Interview' });
    expect(res.status).toBe(200);
    expect(res.body.application.status).toBe('Interview');
    const events = await StatusEvent.find({ applicationId: created.id }).sort({ createdAt: 1 }).lean();
    expect(events.map((e) => [e.status, e.source])).toEqual([
      ['Applied', 'manual'],
      ['Interview', 'manual'],
    ]);
  });

  it('allows moving backwards (manual changes are not rank-limited)', async () => {
    await as(jane).patch(`/api/applications/${created.id}/status`).send({ status: 'Offer' });
    const res = await as(jane).patch(`/api/applications/${created.id}/status`).send({ status: 'Screening' });
    expect(res.body.application.status).toBe('Screening');
  });

  it('does not record an event when the status is unchanged', async () => {
    const res = await as(jane).patch(`/api/applications/${created.id}/status`).send({ status: 'Applied' });
    expect(res.status).toBe(200);
    expect(await StatusEvent.countDocuments({ applicationId: created.id })).toBe(1);
  });

  it('rejects an unknown status or extra-only body', async () => {
    for (const body of [{ status: 'Hired' }, {}, { notes: 'x' }]) {
      const res = await as(jane).patch(`/api/applications/${created.id}/status`).send(body);
      expect(res.status).toBe(400);
    }
  });

  it("returns 404 for another user's application and changes nothing", async () => {
    const res = await as(bob).patch(`/api/applications/${created.id}/status`).send({ status: 'Rejected' });
    expect(res.status).toBe(404);
    expect((await Application.findById(created.id).lean()).status).toBe('Applied');
    expect(await StatusEvent.countDocuments({ userId: bob._id })).toBe(0);
  });

  it('is blocked from a foreign origin', async () => {
    const res = await request(app)
      .patch(`/api/applications/${created.id}/status`)
      .set('Cookie', `session=${signSession(jane._id)}`)
      .set('Origin', 'https://evil.example')
      .send({ status: 'Rejected' });
    expect(res.status).toBe(403);
  });
});

describe('GET /api/applications/:id/events', () => {
  it('returns the timeline newest first, including Gmail subject and summary', async () => {
    const [doc] = await seed(jane, [{ company: 'Stripe', status: 'Rejected', origin: 'gmail' }]);
    await StatusEvent.create([
      { applicationId: doc._id, userId: jane._id, status: 'Applied', source: 'gmail', date: new Date('2026-10-02'), subject: 'Thanks for applying', summary: 'Confirmed.', gmailMessageId: 'm1' },
      { applicationId: doc._id, userId: jane._id, status: 'Rejected', source: 'gmail', date: new Date('2026-10-20'), subject: 'An update', summary: 'Not moving forward.', gmailMessageId: 'm2' },
    ]);

    const res = await as(jane).get(`/api/applications/${doc.id}/events`);
    expect(res.status).toBe(200);
    expect(res.body.events.map((e) => [e.status, e.subject, e.summary])).toEqual([
      ['Rejected', 'An update', 'Not moving forward.'],
      ['Applied', 'Thanks for applying', 'Confirmed.'],
    ]);
  });

  it("returns 404 for another user's application", async () => {
    const [doc] = await seed(jane, [{ company: 'Stripe' }]);
    await StatusEvent.create({ applicationId: doc._id, userId: jane._id, status: 'Applied', source: 'manual' });
    const res = await as(bob).get(`/api/applications/${doc.id}/events`);
    expect(res.status).toBe(404);
  });
});

describe('GET /api/applications/export.csv', () => {
  it('exports the filtered, sorted applications as CSV with a download filename', async () => {
    await seed(jane, [
      { company: 'Beta', status: 'Interview', appliedAt: new Date('2026-11-02T00:00:00Z'), tags: ['remote', 'fintech'] },
      { company: 'Alpha', status: 'Applied', notes: 'Line one\nsaid "hi", ok' },
      { company: 'Gamma', status: 'Rejected' },
    ]);
    await seed(bob, [{ company: 'Bobs' }]);
    const beta = await Application.findOne({ userId: jane._id, company: 'Beta' });
    await StatusEvent.create({ userId: jane._id, applicationId: beta._id, status: 'Interview', source: 'gmail', gmailMessageId: 'm1' });

    const res = await as(jane).get('/api/applications/export.csv?status=Applied,Interview&sort=company');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="job-applications-\d{4}-\d{2}-\d{2}\.csv"$/);

    const text = res.text.replace(/^\uFEFF/, '');
    const lines = text.trimEnd().split('\r\n');
    expect(lines[0]).toMatch(/^Company,Role,Status,Emails,Source,Applied on,/);
    expect(text).toContain('"Line one\nsaid ""hi"", ok"');
    expect(text).not.toContain('Gamma');
    expect(text).not.toContain('Bobs');
    expect(text.indexOf('Alpha')).toBeLessThan(text.indexOf('Beta'));
    expect(text).toContain('Beta,Engineer,Interview,1,Other,2026-11-02');
    expect(text).toMatch(/\r\nAlpha,Engineer,Applied,0,/);
    expect(text).toContain('remote; fintech');
  });

  it('neutralises spreadsheet formulas in cell values', async () => {
    await seed(jane, [{ company: '=HYPERLINK("http://evil")', role: '+cmd' }]);
    const res = await as(jane).get('/api/applications/export.csv');
    expect(res.text).toContain(`"'=HYPERLINK(""http://evil"")",'+cmd`);
  });

  it('requires a session and validates filters', async () => {
    expect((await request(app).get('/api/applications/export.csv')).status).toBe(401);
    expect((await as(jane).get('/api/applications/export.csv?status=Hired')).status).toBe(400);
  });
});
