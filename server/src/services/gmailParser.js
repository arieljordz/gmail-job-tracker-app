/**
 * Turns a Gmail API message (format=full) into the small, plain-text shape the
 * classifier needs. Nothing here is persisted: full bodies never leave memory.
 */
export const MAX_BODY_CHARS = 6000;

export function decodeBase64Url(data) {
  if (!data) return '';
  return Buffer.from(data, 'base64url').toString('utf8');
}

export function getHeader(headers = [], name) {
  const wanted = name.toLowerCase();
  return headers.find((h) => h?.name?.toLowerCase() === wanted)?.value ?? '';
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (match, code) => {
    const lower = code.toLowerCase();
    if (lower.startsWith('#x')) return String.fromCodePoint(Number.parseInt(lower.slice(2), 16));
    if (lower.startsWith('#')) return String.fromCodePoint(Number.parseInt(lower.slice(1), 10));
    return ENTITIES[lower] ?? match;
  });
}

/** Drops script/style/head content and markup, keeping readable line breaks. */
export function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|head|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
      // Inline formatting tags vanish without adding spaces ("<b>Acme</b>!" -> "Acme!").
      .replace(/<\/?(b|i|u|em|strong|span|a|font|small|big|sup|sub|mark|abbr)\b[^>]*>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6]|table|section|article)\s*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  );
}

export function normalizeWhitespace(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Depth-first search for the first non-attachment part of a MIME type. */
function findPart(part, mimeType) {
  if (!part) return null;
  if (part.mimeType?.toLowerCase() === mimeType && part.body?.data && !part.filename) return part;
  for (const child of part.parts ?? []) {
    const found = findPart(child, mimeType);
    if (found) return found;
  }
  return null;
}

/** Plain text preferred; HTML converted to text as a fallback. */
export function extractBody(payload) {
  const plain = findPart(payload, 'text/plain');
  if (plain) return normalizeWhitespace(decodeBase64Url(plain.body.data));
  const html = findPart(payload, 'text/html');
  if (html) return normalizeWhitespace(htmlToText(decodeBase64Url(html.body.data)));
  return '';
}

export function truncate(text, max = MAX_BODY_CHARS) {
  return text.length > max ? text.slice(0, max) : text;
}

/** Upper bound for an email shown in full in the app. */
export const MAX_VIEW_CHARS = 50_000;

/** Full plain-text view of one message for display; never persisted. */
export function toEmailView(message, { maxChars = MAX_VIEW_CHARS } = {}) {
  const { from, subject, date } = parseGmailMessage(message);
  const body = extractBody(message.payload);
  return {
    from,
    to: getHeader(message.payload?.headers, 'To'),
    subject,
    date,
    body: truncate(body, maxChars),
    truncated: body.length > maxChars,
  };
}

export function parseGmailMessage(message) {
  const headers = message.payload?.headers ?? [];
  const headerDate = Date.parse(getHeader(headers, 'Date'));
  const internalDate = Number(message.internalDate);
  // Gmail's internalDate (receipt time) is more reliable than a sender-supplied header.
  const date = Number.isFinite(internalDate) && internalDate > 0
    ? new Date(internalDate)
    : Number.isFinite(headerDate)
      ? new Date(headerDate)
      : new Date();

  return {
    id: message.id,
    threadId: message.threadId,
    from: getHeader(headers, 'From'),
    subject: getHeader(headers, 'Subject'),
    date,
    body: truncate(extractBody(message.payload)),
    unread: isUnread(message),
  };
}

/** Gmail marks unread messages with the UNREAD label; no labels at all means read. */
export function isUnread(message) {
  return (message?.labelIds ?? []).includes('UNREAD');
}
