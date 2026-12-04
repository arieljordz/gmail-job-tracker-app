import { decrypt, encrypt } from '../src/services/crypto.js';

const OTHER_KEY = 'f'.repeat(64);

describe('AES-256-GCM token encryption', () => {
  it('round-trips a refresh token', () => {
    const token = '1//0gExampleRefreshToken-abc_123';
    const sealed = encrypt(token);
    expect(sealed).not.toContain(token);
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(decrypt(sealed)).toBe(token);
  });

  it('uses a fresh IV for every encryption', () => {
    expect(encrypt('same')).not.toBe(encrypt('same'));
  });

  it('rejects tampered ciphertext', () => {
    const [v, iv, tag, ct] = encrypt('secret-value').split(':');
    const flipped = Buffer.from(ct, 'base64');
    flipped[0] ^= 0xff;
    expect(() => decrypt([v, iv, tag, flipped.toString('base64')].join(':'))).toThrow();
  });

  it('rejects decryption with the wrong key', () => {
    expect(() => decrypt(encrypt('secret-value'), OTHER_KEY)).toThrow();
  });

  it('rejects malformed payloads and invalid keys', () => {
    expect(() => decrypt('not-encrypted')).toThrow(/unknown format/);
    expect(() => encrypt('x', 'too-short')).toThrow(/TOKEN_ENCRYPTION_KEY/);
    expect(() => encrypt('')).toThrow(TypeError);
  });
});
