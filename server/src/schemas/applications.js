import { z } from 'zod';
import { SOURCES, STATUSES } from '../constants.js';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export const objectIdParams = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid identifier'),
});

const text = (max) => z.string().trim().max(max);
const emptyToNull = (v) => (v === '' ? null : v);

const money = z.preprocess(emptyToNull, z.coerce.number().nonnegative().max(1e9).nullable());

const salary = z
  .object({
    min: money.optional(),
    max: money.optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => v === '' || /^[A-Z]{3}$/.test(v), 'Currency must be a 3-letter code (e.g. SGD)')
      .optional(),
  })
  .refine((s) => s.min == null || s.max == null || s.min <= s.max, {
    message: 'Minimum salary cannot exceed maximum',
    path: ['min'],
  });

const tags = z
  .array(z.string().trim().min(1).max(50))
  .max(20, 'At most 20 tags')
  .transform((list) => [...new Map(list.map((t) => [t.toLowerCase(), t])).values()]);

/**
 * Fields a client may set. `userId`, `origin` and timestamps are never
 * accepted from the client; unknown keys are stripped.
 */
const fields = {
  company: text(200).min(1, 'Company is required'),
  role: text(200).min(1, 'Role is required'),
  location: text(200),
  jobUrl: z.union([z.literal(''), z.url({ protocol: /^https?$/, error: 'Job URL must be an http(s) link' })]),
  source: z.enum(SOURCES),
  salary,
  status: z.enum(STATUSES),
  appliedAt: z.coerce.date(),
  notes: text(5000),
  contact: z.object({
    name: text(200).optional(),
    email: z.union([z.literal(''), z.email('Contact email is invalid')]).optional(),
  }),
  followUpAt: z.preprocess(emptyToNull, z.coerce.date().nullable()),
  tags,
};

export const createApplicationBody = z.object({
  ...fields,
  location: fields.location.default(''),
  jobUrl: fields.jobUrl.default(''),
  source: fields.source.default('Other'),
  salary: fields.salary.optional(),
  status: fields.status.default('Applied'),
  appliedAt: fields.appliedAt.optional(),
  notes: fields.notes.default(''),
  contact: fields.contact.optional(),
  followUpAt: fields.followUpAt.optional(),
  tags: fields.tags.default([]),
});

export const updateApplicationBody = z
  .object({ ...fields, needsReview: z.boolean() })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update');

export const changeStatusBody = z.object({ status: z.enum(STATUSES) });

// ---- list query -----------------------------------------------------------

/** Accepts `a,b` or repeated `?x=a&x=b`. */
const listOf = (schema) =>
  z.preprocess(
    (v) => (v === undefined || v === '' ? undefined : (Array.isArray(v) ? v : [v]).flatMap((s) => String(s).split(','))),
    z.array(schema).optional(),
  );

const dateParam = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date');

/** Page size used for `limit=all` (the same cap as the board). */
export const LIST_ALL_LIMIT = 1000;

export const SORT_FIELDS =['appliedAt', 'company', 'role', 'status', 'source', 'createdAt', 'updatedAt', 'emailCount'];

export const listApplicationsQuery = z
  .object({
    status: listOf(z.enum(STATUSES)),
    source: listOf(z.enum(SOURCES)),
    q: z.string().trim().max(200).optional(),
    from: dateParam.optional(),
    to: dateParam.optional(),
    needsReview: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
    // Without a sort, `default`: Needs review first, then newest applied.
    sort: z
      .string()
      .regex(
        new RegExp(`^(default|-?(${SORT_FIELDS.join('|')}))$`),
        `sort must be default or one of ${SORT_FIELDS.join(', ')} (prefix - for descending)`,
      )
      .default('default'),
    page: z.coerce.number().int().min(1).default(1),
    // `all` is one page of up to LIST_ALL_LIMIT rows (paging still works beyond that).
    limit: z
      .union([z.literal('all').transform(() => LIST_ALL_LIMIT), z.coerce.number().int().min(1).max(100)])
      .default(20),
  })
  .transform((q) => {
    const from = q.from ? new Date(q.from) : undefined;
    let to;
    if (q.to) {
      to = new Date(q.to);
      // A date-only `to` includes that whole (UTC) day.
      if (DATE_ONLY.test(q.to)) to = new Date(to.getTime() + 24 * 60 * 60 * 1000);
    }
    return { ...q, from, to, toExclusive: Boolean(q.to && DATE_ONLY.test(q.to)) };
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: '`from` must be before `to`', path: ['from'] });
