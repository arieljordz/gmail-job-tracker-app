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
    syncInProgress: { type: Boolean, default: false },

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
    settings: { followUpDays: this.settings?.followUpDays ?? 14 },
  };
};

export const User = mongoose.models.User ?? mongoose.model('User', userSchema);
