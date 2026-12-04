import mongoose from 'mongoose';
import { Application, CASE_INSENSITIVE, toApplicationDTO } from '../models/Application.js';
import { StatusEvent, toStatusEventDTO } from '../models/StatusEvent.js';
import { AppError } from '../middleware/errorHandler.js';
import { STATUS_RANK } from './statusRank.js';

/**
 * All application data access goes through here, and every function takes the
 * owner's userId as its first argument: queries are always scoped by it.
 */
const notFound = () => new AppError('Application not found', { status: 404, code: 'NOT_FOUND' });
const oid = (id) => new mongoose.Types.ObjectId(String(id));
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function recordStatusEvent(userId, application, { source = 'manual', date = new Date(), ...extra } = {}) {
  await StatusEvent.create({
    applicationId: application._id,
    userId,
    status: application.status,
    date,
    source,
    ...extra,
  });
}

export async function listApplications(userId, query) {
  const { status, source, q, from, to, toExclusive, needsReview, sort, page, limit } = query;

  const match = { userId: oid(userId) };
  if (status?.length) match.status = { $in: status };
  if (source?.length) match.source = { $in: source };
  if (needsReview !== undefined) match.needsReview = needsReview;
  if (from || to) {
    match.appliedAt = {};
    if (from) match.appliedAt.$gte = from;
    if (to) match.appliedAt[toExclusive ? '$lt' : '$lte'] = to;
  }
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    match.$or = [{ company: rx }, { role: rx }, { location: rx }, { notes: rx }, { tags: rx }, { 'contact.name': rx }];
  }

  const direction = sort.startsWith('-') ? -1 : 1;
  const field = sort.replace(/^-/, '');
  // Status sorts by pipeline order, not alphabetically.
  const sortKey = field === 'status' ? '_statusRank' : field;

  const pipeline = [
    { $match: match },
    ...(field === 'status'
      ? [
          {
            $addFields: {
              _statusRank: {
                $switch: {
                  branches: Object.entries(STATUS_RANK).map(([s, r]) => ({ case: { $eq: ['$status', s] }, then: r })),
                  default: 99,
                },
              },
            },
          },
        ]
      : []),
    { $sort: { [sortKey]: direction, _id: direction } },
    {
      $facet: {
        items: [{ $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: 'count' }],
      },
    },
  ];

  const [result] = await Application.aggregate(pipeline).collation(CASE_INSENSITIVE);
  const total = result.total[0]?.count ?? 0;

  return {
    items: result.items.map(toApplicationDTO),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getApplication(userId, id) {
  const app = await Application.findOne({ _id: id, userId });
  if (!app) throw notFound();
  return toApplicationDTO(app);
}

export async function createApplication(userId, data) {
  const app = await Application.create({ ...data, userId, origin: 'manual', needsReview: false });
  await recordStatusEvent(userId, app, { date: app.appliedAt ?? new Date() });
  return toApplicationDTO(app);
}

export async function updateApplication(userId, id, data) {
  const app = await Application.findOne({ _id: id, userId });
  if (!app) throw notFound();

  const previousStatus = app.status;
  app.set(data);
  await app.save();

  if (app.status !== previousStatus) await recordStatusEvent(userId, app);
  return toApplicationDTO(app);
}

export async function deleteApplication(userId, id) {
  const { deletedCount } = await Application.deleteOne({ _id: id, userId });
  if (!deletedCount) throw notFound();
  await StatusEvent.deleteMany({ applicationId: id, userId });
}

/** The board loads every application at once; beyond this, it shows the most recently updated. */
export const BOARD_LIMIT = 1000;

export async function listBoard(userId) {
  const docs = await Application.find({ userId }).sort({ updatedAt: -1, _id: -1 }).limit(BOARD_LIMIT + 1).lean();
  return { items: docs.slice(0, BOARD_LIMIT).map(toApplicationDTO), truncated: docs.length > BOARD_LIMIT };
}

/** Moves an application to `status` and records it on the timeline; a no-op if unchanged. */
export async function changeStatus(userId, id, status) {
  const app = await Application.findOne({ _id: id, userId });
  if (!app) throw notFound();
  if (app.status === status) return toApplicationDTO(app);

  app.status = status;
  await app.save();
  await recordStatusEvent(userId, app);
  return toApplicationDTO(app);
}

/** Status timeline, newest first. */
export async function listStatusEvents(userId, id) {
  if (!(await Application.exists({ _id: id, userId }))) throw notFound();
  const events = await StatusEvent.find({ applicationId: id, userId }).sort({ date: -1, createdAt: -1, _id: -1 }).lean();
  return events.map(toStatusEventDTO);
}
