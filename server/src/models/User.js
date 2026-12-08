import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    googleId: { type: String, required: true, unique: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    name: { type: String, trim: true, default: '' },
    avatar: { type: String, default: '' },

    // AES-256-GCM ciphertext (see services/crypto.js). Never selected by
    // default and never serialised; must be requested with `+encryptedRefreshToken`.
    encryptedRefreshToken: { type: String, select: false },
    gmailConnected: { type: Boolean, default: false },

    lastSyncedAt: { type: Date, default: null },
    // Sync lock: set atomically by gmailSync. syncLockedAt lets a lock left by
    // a crashed process expire instead of blocking syncs forever.
    syncInProgress: { type: Boolean, default: false },
    syncLockedAt: { type: Date, default: null },
    lastSyncResult: {
      type: new mongoose.Schema(
        {
          scanned: Number,
          newEmails: Number,
          created: Number,
          updated: Number,
          skipped: Number,
          errors: Number,
          // Emails the keyword rules turned away that a local Ollama sync re-read.
          aiRechecked: Number,
          error: { type: String, default: null },
          trigger: { type: String, enum: ['manual', 'scheduled'] },
          startedAt: Date,
          finishedAt: Date,
        },
        // `errors` is the API's field name for the failure count.
        { _id: false, suppressReservedKeysWarning: true },
      ),
      default: null,
    },

    settings: {
      followUpDays: { type: Number, default: 14, min: 1, max: 365 },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.encryptedRefreshToken;
        delete ret.__v;
        return ret;
      },
    },
  },
);

/** The only user shape that is ever sent to the browser. */
userSchema.methods.toPublic = function toPublic() {
  return {
    id: this._id.toString(),
    email: this.email,
    name: this.name,
    avatar: this.avatar,
    gmailConnected: this.gmailConnected,
    lastSyncedAt: this.lastSyncedAt,
    syncInProgress: this.syncInProgress,
    lastSyncResult: this.lastSyncResult ?? null,
    settings: { followUpDays: this.settings?.followUpDays ?? 14 },
  };
};

export const User = mongoose.models.User ?? mongoose.model('User', userSchema);
