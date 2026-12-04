import mongoose from 'mongoose';
import { EVENT_SOURCES, STATUSES } from '../constants.js';

const { Schema } = mongoose;

/** One entry in an application's status timeline. */
const statusEventSchema = new Schema(
  {
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: STATUSES, required: true },
    date: { type: Date, required: true, default: () => new Date() },
    source: { type: String, enum: EVENT_SOURCES, required: true },
    // Populated for Gmail-triggered events (Milestone 5). Never the email body.
    gmailMessageId: { type: String, default: null },
    subject: { type: String, maxlength: 500, default: '' },
    summary: { type: String, maxlength: 1000, default: '' },
  },
  { timestamps: true },
);

statusEventSchema.index({ userId: 1, applicationId: 1, date: 1 });

export function toStatusEventDTO(doc) {
  const o = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: o._id.toString(),
    applicationId: o.applicationId.toString(),
    status: o.status,
    date: o.date,
    source: o.source,
    gmailMessageId: o.gmailMessageId ?? null,
    subject: o.subject ?? '',
    summary: o.summary ?? '',
  };
}

export const StatusEvent = mongoose.models.StatusEvent ?? mongoose.model('StatusEvent', statusEventSchema);
