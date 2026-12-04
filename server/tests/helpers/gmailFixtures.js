/** Builders for Gmail API message payloads and fake Gmail / Anthropic clients. */

export const b64url = (s) => Buffer.from(s, 'utf8').toString('base64url');

export function gmailMessage({ id, from, subject, date, text, html, parts }) {
  const when = new Date(date);
  const headers = [
    { name: 'From', value: from },
    { name: 'Subject', value: subject },
    { name: 'Date', value: when.toUTCString() },
  ];
  const bodyParts = parts ?? [
    ...(text != null ? [{ mimeType: 'text/plain', filename: '', body: { data: b64url(text) } }] : []),
    ...(html != null ? [{ mimeType: 'text/html', filename: '', body: { data: b64url(html) } }] : []),
  ];
  return {
    id,
    threadId: `thread-${id}`,
    internalDate: String(when.getTime()),
    payload: { mimeType: 'multipart/alternative', headers, parts: bodyParts },
  };
}

/** Realistic sample emails used across the sync tests. */
export const SAMPLE = {
  stripeConfirmation: gmailMessage({
    id: 'msg-stripe-applied',
    from: 'Stripe Recruiting <no-reply@stripe.com>',
    subject: 'Thank you for applying to Stripe',
    date: '2026-10-02T09:00:00Z',
    text: 'Hi Jane,\n\nThanks for applying for the Backend Engineer role at Stripe. Our team will review your application. BODY-MARKER-STRIPE-1',
  }),
  stripeRejectionNoRole: gmailMessage({
    id: 'msg-stripe-rejected',
    from: 'Stripe <no-reply@stripe.com>',
    subject: 'An update on your application',
    date: '2026-10-20T09:00:00Z',
    text: "Hi Jane,\n\nUnfortunately we've decided to move forward with other candidates. BODY-MARKER-STRIPE-2",
  }),
  workdayGlobex: gmailMessage({
    id: 'msg-workday-globex',
    from: 'Workday <globex@myworkday.com>',
    subject: 'Application received',
    date: '2026-10-01T09:00:00Z',
    html: `<html><head><style>p{color:red}</style><script>track()</script></head><body>
      <p>Thank you for your interest in <b>Globex Corporation</b>.</p>
      <p>We have received your application for <i>Data Analyst</i>. BODY-MARKER-GLOBEX</p></body></html>`,
  }),
  linkedinJobAlert: gmailMessage({
    id: 'msg-linkedin-alert',
    from: 'LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>',
    subject: '30+ new jobs for "backend engineer"',
    date: '2026-10-03T09:00:00Z',
    text: 'Your job alert: Backend Engineer at Initech, Platform Engineer at Hooli. Apply now! Your application could be next.',
  }),
};

/** Canned Claude classifications, keyed by a string that appears in the email. */
export const CLASSIFICATIONS = {
  'BODY-MARKER-STRIPE-1': {
    is_job_application: true,
    company: 'Stripe',
    role: 'Backend Engineer',
    status: 'Applied',
    summary: 'Stripe confirmed receipt of the Backend Engineer application.',
  },
  'BODY-MARKER-STRIPE-2': {
    is_job_application: true,
    company: 'stripe',
    role: null,
    status: 'Rejected',
    summary: 'Stripe is not moving forward with the application.',
  },
  'BODY-MARKER-GLOBEX': {
    is_job_application: true,
    company: 'Globex Corporation',
    role: 'Data Analyst',
    status: 'Applied',
    summary: 'Globex received the Data Analyst application via Workday.',
  },
  'new jobs for': {
    is_job_application: false,
    company: null,
    role: null,
    status: null,
    summary: 'LinkedIn job alert listing recommended roles.',
  },
};

/**
 * Minimal stand-in for the Anthropic client: returns the canned JSON whose
 * marker appears in the user message. `overrides[marker]` may be a raw text
 * reply or a function that throws.
 */
export function fakeAnthropic(classifications = CLASSIFICATIONS, overrides = {}) {
  const calls = [];
  return {
    calls,
    messages: {
      async create(params) {
        calls.push(params);
        const content = params.messages[0].content;
        for (const [marker, value] of Object.entries(overrides)) {
          if (content.includes(marker)) {
            if (typeof value === 'function') return value(params);
            return { stop_reason: 'end_turn', content: [{ type: 'text', text: value }] };
          }
        }
        const marker = Object.keys(classifications).find((m) => content.includes(m));
        if (!marker) throw new Error(`fakeAnthropic: no canned classification for: ${content.slice(0, 120)}`);
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(classifications[marker]) }] };
      },
    },
  };
}

/** Fake Gmail client factory over an in-memory mailbox. */
export function fakeGmail(messages, { listDelayMs = 0 } = {}) {
  const byId = new Map(messages.map((m) => [m.id, m]));
  const state = { tokens: [], queries: [], fetched: [] };
  const factory = (refreshToken) => {
    state.tokens.push(refreshToken);
    return {
      async listMessageIds(query) {
        state.queries.push(query);
        if (listDelayMs) await new Promise((r) => setTimeout(r, listDelayMs));
        return [...byId.keys()];
      },
      async getMessage(id) {
        state.fetched.push(id);
        return byId.get(id);
      },
    };
  };
  return { factory, state, add: (m) => byId.set(m.id, m) };
}
