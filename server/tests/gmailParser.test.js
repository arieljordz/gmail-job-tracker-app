import {
  MAX_BODY_CHARS,
  decodeBase64Url,
  extractBody,
  getHeader,
  htmlToText,
  parseGmailMessage,
} from '../src/services/gmailParser.js';
import { b64url, gmailMessage } from './helpers/gmailFixtures.js';

describe('decodeBase64Url', () => {
  it('decodes URL-safe base64 including - and _ characters and UTF-8', () => {
    const original = 'Café ✓ ~~~???>>> naïve';
    const encoded = b64url(original);
    expect(encoded).toMatch(/[-_]/); // ensures URL-safe alphabet is exercised
    expect(decodeBase64Url(encoded)).toBe(original);
  });

  it('returns an empty string for missing data', () => {
    expect(decodeBase64Url(undefined)).toBe('');
  });
});

describe('getHeader', () => {
  it('is case-insensitive', () => {
    expect(getHeader([{ name: 'SUBJECT', value: 'Hi' }], 'subject')).toBe('Hi');
    expect(getHeader([], 'From')).toBe('');
  });
});

describe('extractBody', () => {
  it('prefers text/plain over text/html', () => {
    const msg = gmailMessage({ id: '1', from: 'a', subject: 's', date: '2026-01-01', text: 'plain version', html: '<p>html version</p>' });
    expect(extractBody(msg.payload)).toBe('plain version');
  });

  it('falls back to text/html, removing script/style and tags and decoding entities', () => {
    const html = `<html><head><title>T</title><style>.x{color:red}</style></head><body>
      <script type="text/javascript">alert("x")</script>
      <!-- tracking comment -->
      <p>Thanks&nbsp;for applying to <b>Acme &amp; Co</b>&#33;</p><div>Next&nbsp;steps &lt;soon&gt;</div>
      <noscript>enable js</noscript></body></html>`;
    const text = htmlToText(html);
    expect(text).not.toMatch(/alert|color:red|tracking comment|enable js|<\/?(p|b|div|script|style)\b/);
    const msg = gmailMessage({ id: '1', from: 'a', subject: 's', date: '2026-01-01', html });
    expect(extractBody(msg.payload)).toBe('Thanks for applying to Acme & Co!\nNext steps <soon>');
  });

  it('finds bodies in nested multipart structures and ignores attachments', () => {
    const payload = {
      mimeType: 'multipart/mixed',
      parts: [
        { mimeType: 'text/plain', filename: 'resume.txt', body: { attachmentId: 'a1', data: b64url('ATTACHMENT') } },
        {
          mimeType: 'multipart/alternative',
          parts: [{ mimeType: 'text/plain', filename: '', body: { data: b64url('nested body') } }],
        },
      ],
    };
    expect(extractBody(payload)).toBe('nested body');
  });

  it('handles single-part messages', () => {
    expect(extractBody({ mimeType: 'text/plain', body: { data: b64url('single part') } })).toBe('single part');
  });

  it('returns an empty string when there is no text', () => {
    expect(extractBody({ mimeType: 'multipart/mixed', parts: [] })).toBe('');
  });
});

describe('parseGmailMessage', () => {
  it('extracts From, Subject, Date and a truncated body', () => {
    const long = `${'x'.repeat(MAX_BODY_CHARS)}TAIL-SHOULD-BE-CUT`;
    const msg = gmailMessage({
      id: 'm1',
      from: 'Acme <jobs@acme.com>',
      subject: 'Your application',
      date: '2026-11-02T08:30:00Z',
      text: long,
    });
    const parsed = parseGmailMessage(msg);
    expect(parsed).toMatchObject({ id: 'm1', from: 'Acme <jobs@acme.com>', subject: 'Your application' });
    expect(parsed.date.toISOString()).toBe('2026-11-02T08:30:00.000Z');
    expect(parsed.body).toHaveLength(MAX_BODY_CHARS);
    expect(parsed.body).not.toContain('TAIL');
  });

  it('falls back to the Date header when internalDate is missing', () => {
    const msg = gmailMessage({ id: 'm2', from: 'a', subject: 's', date: '2026-03-04T05:06:07Z', text: 'x' });
    delete msg.internalDate;
    expect(parseGmailMessage(msg).date.toISOString()).toBe('2026-03-04T05:06:07.000Z');
  });
});
