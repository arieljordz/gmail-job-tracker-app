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

/** Adds `emailCount`: how many Gmail emails the sync has linked to each application. */
const emailCountStages = [
  {
    $lookup: {
      from: StatusEvent.collection.name,
      let: { appId: '$_id', userId: '$userId' },
      pipeline: [
        {
          $match: {
            $expr: { $and: [{ $eq: ['$userId', '$$userId'] }, { $eq: ['$applicationId', '$$appId'] }] },
            source: 'gmail',
          },
        },
        { $count: 'n' },
      ],
      as: '_emails',
    },
  },
  { $addFields: { emailCount: { $ifNull: [{ $first: '$_emails.n' }, 0] } } },
  { $project: { _emails: 0 } },
];

/** The default view lists Needs review (unread) applications first, newest applied first within each group. */
const DEFAULT_SORT = '-appliedAt';
const effectiveSort = (sort) => (sort === 'default' ? DEFAULT_SORT : sort);

const sortsByEmailCount = (query) => effectiveSort(query.sort).replace(/^-/, '') === 'emailCount';

/** Count after paging, unless sorting by it already added the count to every row. */
const emailCountAfterPaging = (query) => (sortsByEmailCount(query) ? [] : emailCountStages);

/** $match + sort stages shared by the table list and the CSV export. */
function filteredSortedStages(userId, query) {
  const { status, source, q, from, to, toExclusive, needsReview, sort } = query;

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

  const direction = effectiveSort(sort).startsWith('-') ? -1 : 1;
  const field = effectiveSort(sort).replace(/^-/, '');
  // Status sorts by pipeline order, not alphabetically.
  const sortKey = field === 'status' ? '_statusRank' : field;

  return [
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
    ...(sortsByEmailCount(query) ? emailCountStages : []),
    {
      $sort: {
        ...(sort === 'default' && { needsReview: -1 }),
        [sortKey]: direction,
        _id: direction,
      },
    },
  ];
}

export async function listApplications(userId, query) {
  const { page, limit } = query;
  const pipeline = [
    ...filteredSortedStages(userId, query),
    {
      $facet: {
        items: [{ $skip: (page - 1) * limit }, { $limit: limit }, ...emailCountAfterPaging(query)],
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

/** Upper bound for one CSV export. */
export const EXPORT_LIMIT = 10_000;

/** Every application matching the table's filters and sort (no paging), for CSV export. */
export async function exportApplications(userId, query) {
  const docs = await Application.aggregate([
    ...filteredSortedStages(userId, query),
    { $limit: EXPORT_LIMIT },
    ...emailCountAfterPaging(query),
  ]).collation(CASE_INSENSITIVE);
  return docs.map(toApplicationDTO);
}
