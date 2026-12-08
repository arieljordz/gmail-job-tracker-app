/**
 * Email classifier backed by a local Ollama model (https://ollama.com). Returns
 * the same { is_job_application, company, role, status, summary } shape as the
 * keyword rules. Nothing leaves the machine: Ollama runs on localhost.
 *
 * Only usable where Ollama runs (your own PC), so it is opt-in via
 * CLASSIFIER=ollama; see emailClassifier.js for the keyword fallback.
 */
import pLimit from 'p-limit';
import { STATUSES } from '../constants.js';
import { cleanCompany, companyFromSender, detectStatus, isAlertEmail, summarize } from './ruleClassifier.js';

/** Ollama isn't running, or the model isn't pulled: nothing to gain by retrying this sync. */
export class OllamaUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'OllamaUnavailableError';
  }
}

/** Body characters sent to the model: enough for any status email, short enough to stay fast. */
export const LLM_BODY_CHARS = 3000;

const NO_STATUS = 'None';

/**
 * Ollama constrains the reply to this JSON schema. The summary comes first so
 * the model describes the email before it picks a stage, and status "None"
 * means "not about the user's hiring process": small models judge one stage
 * label better than a separate yes/no. Empty strings mean "unknown".
 */
const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    status: { type: 'string', enum: [...STATUSES, NO_STATUS] },
    company: { type: 'string' },
    role: { type: 'string' },
  },
  required: ['summary', 'status', 'company', 'role'],
};

const SYSTEM_PROMPT = `You sort emails in a job seeker's inbox. For one email, first summarize what it says, then give the hiring stage it shows, the employer and the job title.

summary: one short sentence about what this email says, written before choosing the status.

status:
- Applied: confirms an application was received or submitted.
- Screening: asks for or schedules a recruiter call or phone screen about a job the user applied for.
- Assessment: an online test, coding challenge or take-home task.
- Interview: an interview invitation, scheduling or confirmation.
- Offer: a job offer.
- Rejected: the employer is not moving forward with the user.
- Withdrawn: the user's application was withdrawn.
- None: anything else, such as job alerts, job recommendations, newsletters, marketing, webinars, or a recruiter pitching a job the user did not apply for.
Any status other than None needs the user to already be in that employer's hiring process. A recruiter or agency reaching out first, even one offering an interview, is None.
A stage mentioned only as a possibility ("if selected, we will schedule an interview") does not count.

Examples:
- "After careful review we have chosen other candidates whose experience more closely matches the role." -> Rejected
- "We'd like to find a time to talk about the position you applied for." -> Screening
- "I found your profile and have a great role with my client. Interested in an interview?" -> None
- "Thanks for applying. If your profile matches, we will contact you to arrange an interview." -> Applied
- "We are delighted to extend you an offer." -> Offer
- "New jobs matching your search: Data Engineer at Vandelay." -> None

company: the hiring employer's name only, without words like Careers, Recruiting or Talent. Never the platform that sent the email (Workday, Greenhouse, Lever, iCIMS, Taleo, SmartRecruiters, LinkedIn, Indeed, JobStreet and similar). Empty if unknown.
role: the job title, or empty if the email doesn't name one.`;

const clip = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');

const NOT_JOB = (summary) => ({
  is_job_application: false,
  company: null,
  role: null,
  status: null,
  summary: summary || 'Not about a job application.',
});

/** "Acme Careers" / "Globex Recruiting Team" -> the employer's name. */
const SENDER_SUFFIX = /(\s+(careers?|recruiting|recruitment|talent(\s+acquisition)?|hiring(\s+team)?|hr|jobs|people|team))+$/i;

/** Turns the model's raw JSON into a classifier result the matcher can trust. */
export function normalizeResult(raw, email) {
  if (!raw || typeof raw !== 'object') throw new Error('Ollama returned no JSON object');
  const summary = clip(raw.summary, 300);
  if (!STATUSES.includes(raw.status)) return NOT_JOB(summary);
  // The keyword rules' stage, when they find one, is precise (hypotheticals
  // like "if selected, we'll interview" don't count); the model fills the gaps.
  const status = detectStatus(`${email.subject ?? ''}\n${email.body ?? ''}`) ?? raw.status;

  const company = cleanCompany(clip(raw.company, 100).replace(SENDER_SUFFIX, '')) ?? companyFromSender(email.from ?? '');
  if (!company) return NOT_JOB(`Looks like a ${status} email, but the company could not be identified.`);

  let role = clip(raw.role, 100) || null;
  if (role && role.toLowerCase() === company.toLowerCase()) role = null;

  return {
    is_job_application: true,
    company,
    role,
    status,
    summary: summary || summarize(status, company, role),
  };
}

function userMessage({ from = '', subject = '', date, body = '' }) {
  const when = date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : '';
  return `From: ${from}\nSubject: ${subject}\nDate: ${when}\n\n${body.slice(0, LLM_BODY_CHARS)}`;
}

/**
 * @param {object} [options]
 * @param {string} [options.baseUrl] Ollama server, e.g. http://127.0.0.1:11434.
 * @param {string} [options.model] A pulled model, e.g. qwen2.5:3b.
 * @param {typeof fetch} [options.fetch] Injectable for tests.
 * @param {number} [options.numGpu] Layers on the GPU; 0 = CPU only. Unset: Ollama decides.
 * @param {number} [options.timeoutMs] Per email; generous for a cold model load.
 */
export function createOllamaClassifier({
  baseUrl = 'http://127.0.0.1:11434',
  model = 'qwen2.5:3b',
  numGpu,
  fetch: fetchImpl = globalThis.fetch,
  timeoutMs = 120_000,
} = {}) {
  const root = baseUrl.replace(/\/+$/, '');
  // Ollama answers one request at a time anyway; queueing here keeps the timeout per email.
  const queue = pLimit(1);

  async function request(path, init, ms) {
    try {
      return await fetchImpl(`${root}${path}`, { ...init, signal: AbortSignal.timeout(ms) });
    } catch (err) {
      if (err?.name === 'TimeoutError') throw new Error(`Ollama took longer than ${Math.round(ms / 1000)}s`);
      throw new OllamaUnavailableError(`Ollama is not reachable at ${root} (${err?.cause?.code ?? err?.message})`);
    }
  }

  /** Is Ollama running with the model pulled? Never throws. */
  async function checkAvailable() {
    try {
      const res = await request('/api/tags', { method: 'GET' }, 5000);
      if (!res.ok) return { ok: false, reason: `Ollama answered HTTP ${res.status}` };
      const { models = [] } = await res.json();
      const wanted = model.includes(':') ? model : `${model}:latest`;
      const names = models.flatMap((m) => [m.name, m.model]).filter(Boolean);
      if (!names.includes(wanted)) return { ok: false, reason: `model ${model} is not pulled (run: ollama pull ${model})` };
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: err.message };
    }
  }

  async function classify(email) {
    // Same cheap filter as the keyword rules: job alerts never reach the model.
    if (isAlertEmail(email)) return NOT_JOB('Job alert or newsletter.');

    const res = await queue(() =>
      request(
        '/api/chat',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            stream: false,
            format: RESPONSE_SCHEMA,
            keep_alive: '10m',
            options: { temperature: 0, num_ctx: 4096, ...(numGpu !== undefined && { num_gpu: numGpu }) },
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: userMessage(email) },
            ],
          }),
        },
        timeoutMs,
      ),
    );
    if (res.status === 404) throw new OllamaUnavailableError(`model ${model} is not pulled (run: ollama pull ${model})`);
    if (!res.ok) throw new Error(`Ollama answered HTTP ${res.status}`);

    const data = await res.json();
    let raw;
    try {
      raw = JSON.parse(data?.message?.content ?? '');
    } catch {
      throw new Error('Ollama returned invalid JSON');
    }
    return normalizeResult(raw, email);
  }

  return { model: `ollama:${model}`, checkAvailable, classify };
}
