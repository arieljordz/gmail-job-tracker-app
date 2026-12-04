import mongoose from 'mongoose';

const { Schema } = mongoose;

/** One row per Gmail message the sync has handled, so it is never processed twice. */
const processedEmailSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  gmailMessageId: { type: String, required: true },
  result: { type: String, enum: ['job', 'not_job', 'error'], required: true },
  processedAt: { type: Date, required: true, default: () => new Date() },
});

processedEmailSchema.index({ userId: 1, gmailMessageId: 1 }, { unique: true });

export const ProcessedEmail = mongoose.models.ProcessedEmail ?? mongoose.model('ProcessedEmail', processedEmailSchema);
