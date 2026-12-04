import mongoose from 'mongoose';
import { SOURCES, STATUSES } from '../constants.js';
import { Application, toApplicationDTO } from '../models/Application.js';
import { followUpFilter } from './followUps.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEKS = 12;
const FOLLOW_UP_LIST_LIMIT = 20;

/** Monday 00:00 UTC of the week containing `date`. */
export function weekStartUTC(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const offset = (d.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(d.getTime() - offset * DAY_MS);
}

/**
 * Dashboard data for one user.
 *
 * Response rate follows the spec's definition: applications whose status is
 * beyond "Applied" (Screening, Assessment, Interview, Offer, Rejected and
 * Withdrawn) divided by all applications.
 */
export async function getStats(userId, { followUpDays, now = new Date() } = {}) {
  const uid = new mongoose.Types.ObjectId(String(userId));
  const firstWeek = new Date(weekStartUTC(now).getTime() - (WEEKS - 1) * 7 * DAY_MS);

  const [facets] = await Application.aggregate([
    { $match: { userId: uid } },
    {
      $facet: {
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        bySource: [{ $group: { _id: '$source', count: { $sum: 1 } } }],
        needsReview: [{ $match: { needsReview: true } }, { $count: 'count' }],
        perWeek: [
          { $match: { appliedAt: { $gte: firstWeek } } },
          {
            $group: {
              _id: { $dateTrunc: { date: '$appliedAt', unit: 'week', startOfWeek: 'monday', timezone: 'UTC' } },
              count: { $sum: 1 },
            },
          },
        ],
      },
    },
  ]);

  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const row of facets.byStatus) if (row._id in byStatus) byStatus[row._id] = row.count;
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
  const responded = total - byStatus.Applied;

  const counts = new Map(facets.perWeek.map((row) => [new Date(row._id).getTime(), row.count]));
  const perWeek = Array.from({ length: WEEKS }, (_, i) => {
    const start = new Date(firstWeek.getTime() + i * 7 * DAY_MS);
    return { weekStart: start.toISOString().slice(0, 10), count: counts.get(start.getTime()) ?? 0 };
  });

  const bySource = facets.bySource
    .filter((row) => SOURCES.includes(row._id))
    .map((row) => ({ source: row._id, count: row.count }))
    .sort((a, b) => b.count - a.count || SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source));

  const filter = followUpFilter(uid, followUpDays, now);
  const [followUpCount, followUpDocs] = await Promise.all([
    Application.countDocuments(filter),
    Application.find(filter).sort({ updatedAt: 1, _id: 1 }).limit(FOLLOW_UP_LIST_LIMIT).lean(),
  ]);

  return {
    total,
    byStatus,
    responded,
    responseRate: total ? responded / total : null,
    needsReview: facets.needsReview[0]?.count ?? 0,
    perWeek,
    bySource,
    followUps: { days: followUpDays, count: followUpCount, items: followUpDocs.map(toApplicationDTO) },
  };
}
