import mongoose from 'mongoose';

const { Schema } = mongoose;

/** One row per Gmail message the sync has handled, so it is never processed twice. */
const processedEmailSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  gmailMessageId: { type: String, required: true },
  result: { type: String, enum: ['job', 'not_job', 'error'], required: true },
  processedAt: { type: Date, required: true, default: () => new Date() },
  // Which classifier made the call. Rows from before this field count as 'rules'.
  // A local Ollama sync re-reads 'rules' rows that ended as not_job/error once.
  classifiedBy: { type: String, enum: ['rules', 'ollama'], default: 'rules' },
});

processedEmailSchema.index({ userId: 1, gmailMessageId: 1 }, { unique: true });
processedEmailSchema.index({ userId: 1, result: 1, processedAt: -1 });

export const ProcessedEmail = mongoose.models.ProcessedEmail ?? mongoose.model('ProcessedEmail', processedEmailSchema);
