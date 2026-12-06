import mongoose from 'mongoose';
import { ORIGINS, SOURCES, STATUSES } from '../constants.js';

const { Schema } = mongoose;

/** Case-insensitive collation used for company/role matching and sorting. */
export const CASE_INSENSITIVE = Object.freeze({ locale: 'en', strength: 2 });

const applicationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    company: { type: String, required: true, trim: true, maxlength: 200 },
    // Optional at the model level: Gmail imports may not know the role.
    role: { type: String, trim: true, maxlength: 200, default: '' },
    location: { type: String, trim: true, maxlength: 200, default: '' },
    jobUrl: { type: String, trim: true, maxlength: 2000, default: '' },
    source: { type: String, enum: SOURCES, default: 'Other' },
    salary: {
      min: { type: Number, min: 0, default: null },
      max: { type: Number, min: 0, default: null },
      currency: { type: String, trim: true, uppercase: true, maxlength: 3, default: '' },
    },
    status: { type: String, enum: STATUSES, default: 'Applied', required: true },
    appliedAt: { type: Date, default: () => new Date() },
    notes: { type: String, maxlength: 5000, default: '' },
    contact: {
      name: { type: String, trim: true, maxlength: 200, default: '' },
      email: { type: String, trim: true, lowercase: true, maxlength: 320, default: '' },
    },
    followUpAt: { type: Date, default: null },
    tags: { type: [{ type: String, trim: true, maxlength: 50 }], default: [] },
    origin: { type: String, enum: ORIGINS, default: 'manual' },
    needsReview: { type: Boolean, default: false },
  },
  { timestamps: true },
);

applicationSchema.index({ userId: 1, company: 1, role: 1 }, { collation: CASE_INSENSITIVE });
applicationSchema.index({ userId: 1, appliedAt: -1 });

/** API representation. */
export function toApplicationDTO(doc) {
  const o = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: o._id.toString(),
    company: o.company,
    role: o.role ?? '',
    location: o.location ?? '',
    jobUrl: o.jobUrl ?? '',
    source: o.source,
    salary: {
      min: o.salary?.min ?? null,
      max: o.salary?.max ?? null,
      currency: o.salary?.currency ?? '',
    },
    status: o.status,
    appliedAt: o.appliedAt,
    notes: o.notes ?? '',
    contact: { name: o.contact?.name ?? '', email: o.contact?.email ?? '' },
    followUpAt: o.followUpAt ?? null,
    tags: o.tags ?? [],
    origin: o.origin,
    needsReview: Boolean(o.needsReview),
    // Only the list and the export compute it; other endpoints leave it out.
    ...(o.emailCount !== undefined && { emailCount: o.emailCount }),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

export const Application = mongoose.models.Application ?? mongoose.model('Application', applicationSchema);
