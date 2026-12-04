import request from 'supertest';
import { createApp } from '../src/app.js';
import { Application } from '../src/models/Application.js';
import { User } from '../src/models/User.js';
import { signSession } from '../src/services/session.js';
import { getStats, weekStartUTC, WEEKS } from '../src/services/statsService.js';
import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memoryDb.js';

const NOW = new Date('2026-12-05T10:00:00Z'); // a Saturday
const daysAgo = (n) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

let jane;
let bob;

async function seed(user, docs) {
  // insertMany with timestamps:false so updatedAt can be set explicitly.
  return Application.insertMany(
    docs.map((d) => ({ role: 'Engineer', source: 'Other', createdAt: d.updatedAt ?? NOW, updatedAt: NOW, ...d, userId: user._id })),
    { timestamps: false },
  );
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

describe('weekStartUTC', () => {
  it('returns the Monday of the week, at UTC midnight', () => {
    expect(weekStartUTC(NOW).toISOString()).toBe('2026-11-30T00:00:00.000Z');
    expect(weekStartUTC(new Date('2026-11-30T00:00:00Z')).toISOString()).toBe('2026-11-30T00:00:00.000Z');
    expect(weekStartUTC(new Date('2026-12-06T23:59:59Z')).toISOString()).toBe('2026-11-30T00:00:00.000Z');
  });
});

describe('getStats', () => {
  it('returns zeros for a user with no applications', async () => {
    const stats = await getStats(jane._id, { followUpDays: 14, now: NOW });
    expect(stats).toMatchObject({ total: 0, responded: 0, responseRate: null, needsReview: 0, bySource: [] });
    expect(Object.values(stats.byStatus).every((n) => n === 0)).toBe(true);
    expect(stats.perWeek).toHaveLength(WEEKS);
    expect(stats.followUps).toEqual({ days: 14, count: 0, items: [] });
  });

  it('counts by status and source, and computes the response rate as "beyond Applied" / total', async () => {
    await seed(jane, [
      { company: 'A', status: 'Applied', source: 'LinkedIn' },
      { company: 'B', status: 'Applied', source: 'LinkedIn' },
      { company: 'C', status: 'Interview', source: 'Indeed' },
      { company: 'D', status: 'Rejected', source: 'LinkedIn', needsReview: true },
      { company: 'E', status: 'Withdrawn', source: 'Referral' },
    ]);
    await seed(bob, [{ company: 'X', status: 'Offer', source: 'Indeed' }]);

    const stats = await getStats(jane._id, { followUpDays: 14, now: NOW });
    expect(stats.total).toBe(5);
    expect(stats.byStatus).toEqual({ Applied: 2, Screening: 0, Assessment: 0, Interview: 1, Offer: 0, Rejected: 1, Withdrawn: 1 });
    expect(stats.responded).toBe(3);
    expect(stats.responseRate).toBeCloseTo(0.6);
    expect(stats.needsReview).toBe(1);
    expect(stats.bySource).toEqual([
      { source: 'LinkedIn', count: 3 },
      { source: 'Indeed', count: 1 },
      { source: 'Referral', count: 1 },
    ]);
  });

  it('buckets applications per week (Monday start, UTC) over the last 12 weeks, zero-filled', async () => {
    await seed(jane, [
      { company: 'This week', appliedAt: new Date('2026-11-30T00:00:00Z') },
      { company: 'This week 2', appliedAt: new Date('2026-12-05T00:00:00Z') },
      { company: 'Last week', appliedAt: new Date('2026-11-29T00:00:00Z') },
      { company: 'Too old', appliedAt: new Date('2026-08-01T00:00:00Z') },
    ]);
    const { perWeek } = await getStats(jane._id, { followUpDays: 14, now: NOW });
    expect(perWeek).toHaveLength(12);
    expect(perWeek[0].weekStart).toBe('2026-09-14');
    expect(perWeek.at(-1)).toEqual({ weekStart: '2026-11-30', count: 2 });
    expect(perWeek.at(-2)).toEqual({ weekStart: '2026-11-23', count: 1 });
    expect(perWeek.reduce((sum, w) => sum + w.count, 0)).toBe(3);
  });

  it('lists follow-ups: still Applied and not updated within followUpDays, oldest first', async () => {
    await seed(jane, [
      { company: 'Stale', status: 'Applied', updatedAt: daysAgo(30) },
      { company: 'Older', status: 'Applied', updatedAt: daysAgo(40) },
      { company: 'Fresh', status: 'Applied', updatedAt: daysAgo(3) },
      { company: 'Moved on', status: 'Interview', updatedAt: daysAgo(60) },
    ]);
    await seed(bob, [{ company: 'Bobs', status: 'Applied', updatedAt: daysAgo(60) }]);

    const two = await getStats(jane._id, { followUpDays: 14, now: NOW });
    expect(two.followUps.count).toBe(2);
    expect(two.followUps.items.map((a) => a.company)).toEqual(['Older', 'Stale']);

    const longer = await getStats(jane._id, { followUpDays: 35, now: NOW });
    expect(longer.followUps.items.map((a) => a.company)).toEqual(['Older']);
  });
});

describe('GET /api/stats', () => {
  it("uses the user's followUpDays setting and requires a session", async () => {
    await User.updateOne({ _id: jane._id }, { 'settings.followUpDays': 3 });
    await seed(jane, [{ company: 'Week old', status: 'Applied', updatedAt: new Date(Date.now() - 7 * 86_400_000) }]);
    const app = createApp();

    expect((await request(app).get('/api/stats')).status).toBe(401);
    const res = await request(app).get('/api/stats').set('Cookie', `session=${signSession(jane._id)}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.followUps).toMatchObject({ days: 3, count: 1 });
  });
});
