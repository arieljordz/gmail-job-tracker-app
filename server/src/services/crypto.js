import crypto from 'node:crypto';
import { env } from '../config/env.js';

/**
 * AES-256-GCM encryption for secrets at rest (Google refresh tokens).
 *
 * Output format: "v1:<iv>:<authTag>:<ciphertext>" (each part base64).
 * A fresh 12-byte IV is generated per call; the auth tag makes tampering or a
 * wrong key fail loudly on decrypt instead of returning garbage.
 */
const VERSION = 'v1';
const IV_BYTES = 12;

function getKey(hexKey = env.TOKEN_ENCRYPTION_KEY) {
  if (!hexKey || !/^[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new Error('TOKEN_ENCRYPTION_KEY is not configured (expected 64 hex characters)');
  }
  return Buffer.from(hexKey, 'hex');
}

export function encrypt(plaintext, hexKey) {
  if (typeof plaintext !== 'string' || plaintext.length === 0) {
    throw new TypeError('encrypt() expects a non-empty string');
  }
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(hexKey), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join(':');
}

export function decrypt(payload, hexKey) {
  const parts = typeof payload === 'string' ? payload.split(':') : [];
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error('Encrypted payload has an unknown format');
  }
  const [, iv, tag, ciphertext] = parts.map((p, i) => (i === 0 ? p : Buffer.from(p, 'base64')));
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(hexKey), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
