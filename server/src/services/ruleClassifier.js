/**
 * Email classifier: free, offline keyword rules decide whether an email is
 * about one of the user's applications and extract { company, role, status }
 * as { is_job_application, company, role, status, summary }.
 *
 * Unusual wording is missed, and company/role extraction relies on common
 * phrasings ("applying to X", "the Y role"). New applications created from it
 * are marked "Needs review" by the matcher.
 */

// ---- not-a-job-application filters -------------------------------------------

const ALERT_SUBJECT =
  /\b\d+\+?\s+(new\s+)?jobs?\b|job\s*alert|jobs?\s+(you\s+may|for\s+you|matching|recommended)|recommended\s+jobs?|\b(is|are)\s+hiring\b|new\s+jobs?\b|job\s+digest|newsletter|webinar/i;
const ALERT_SENDER = /job-?alerts?|newsletter|digest/i;

/** At least one of these must appear for any email to count as job-related. */
const JOB_CONTEXT =
  /\b(applica(tion|nt)s?|applying|applied|candida(te|cy)|position|role|interview\w*|recruit\w*|hiring|vacanc\w+|opening|resume|cv|job)\b/i;

/** A sentence with these words is hypothetical ("if selected, we'll schedule an interview"). */
const CONDITIONAL = /\b(if|should|may|might|once|whether|unless|in case)\b/i;

// ---- status rules, strongest stage first ------------------------------------------

const STATUS_RULES = [
  {
    status: 'Rejected',
    patterns: [
      /\bunfortunately\b/i,
      /\bnot\s+(be\s+)?(moving|move|going)\s+forward\b/i,
      /\b(move|moving|proceed|proceeding|go|going)\s+(forward\s+)?with\s+(other|another|different)\s+(candidates?|applicants?)/i,
      /\b(pursue|pursuing)\s+(other|another)\s+(candidates?|applicants?)/i,
      /\bdecided\s+not\s+to\s+(proceed|progress|move|continue)/i,
      /\b(will\s+not|won'?t|cannot|can'?t|unable\s+to)\s+(be\s+)?(progress|proceed|move\s+forward|offer\s+you)/i,
      /\bregret\s+to\s+inform\b/i,
      /\bnot\s+(been\s+)?(selected|successful|shortlisted)\b/i,
      /\bunsuccessful\b/i,
      /\bposition\s+has\s+(now\s+)?been\s+filled\b/i,
      /\bno\s+longer\s+(being\s+)?consider/i,
    ],
  },
  {
    status: 'Withdrawn',
    patterns: [
      /\b(you\s+have|you'?ve)\s+withdrawn\b/i,
      /\bapplication\s+(has\s+been|was|is)\s+(successfully\s+)?withdrawn\b/i,
      /\bwithdrawal\s+(of\s+your\s+application|confirmation|request)/i,
    ],
  },
  {
    status: 'Offer',
    patterns: [
      /\boffer\s+letter\b/i,
      /\b(pleased|delighted|happy|excited|thrilled)\s+to\s+(extend|offer|make)\b/i,
      /\b(job|employment|formal|verbal|written)\s+offer\b/i,
      /\boffer\s+of\s+employment\b/i,
      /\bextend\s+(you\s+)?an?\s+offer\b/i,
    ],
  },
  {
    status: 'Screening',
    patterns: [
      /\bphone\s+screen(ing)?\b/i,
      /\bscreening\s+(call|interview|chat)\b/i,
      /\b(recruiter|introductory|intro|initial|exploratory)\s+(phone\s+|video\s+)?(call|chat|conversation)\b/i,
      /\b(quick|brief|short)\s+(call|chat)\b/i,
    ],
  },
  {
    status: 'Interview',
    patterns: [
      /\binvite\s+you\s+(to|for)\s+(an?\s+|the\s+|your\s+)?(\w+\s+)?interview/i,
      /\binterview\s+(invitation|invite|request|confirmation|confirmed|schedule|scheduled|details|availability|slot|time)/i,
      /\bschedul\w*\s+(an?|your|the)\s+(\w+\s+){0,2}interview/i,
      /\byour\s+(upcoming\s+|next\s+)?interview\b/i,
      /\b(would|'d)\s+(like|love)\s+to\s+(invite\s+you\s+to\s+)?interview\b/i,
      /\b(next|final|second|third)\s+(round|stage)\b/i,
      /\b(onsite|on-site|panel|technical)\s+interview\b/i,
      /\bavailability\s+(for|to)\s+(an?\s+|the\s+)?(\w+\s+)?interview/i,
    ],
  },
  {
    status: 'Assessment',
    patterns: [
      /\b(online|technical|coding|skills?|cognitive|aptitude)\s+(assessment|test|challenge|exercise)\b/i,
      /\btake[-\s]home\b/i,
      /\b(hackerrank|codility|codesignal|testgorilla|hirevue)\b/i,
      /\bcomplete\s+(the|an|your|this|our)\s+(\w+\s+)?(assessment|test|challenge)\b/i,
      /\bassessment\s+(invitation|invite|link)\b/i,
    ],
  },
  {
    status: 'Applied',
    unconditional: true,
    patterns: [
      /\bthanks?(\s+you)?\s+for\s+(applying|your\s+application|submitting|your\s+interest)\b/i,
      /\b(application|resume|cv)\s+(has\s+been\s+|was\s+|is\s+)?(successfully\s+)?(received|submitted|sent)\b/i,
      /\breceived\s+your\s+(application|resume|cv)\b/i,
      /\byour\s+application\s+(to|for|with|at)\b/i,
      /\bapplication\s+confirmation\b/i,
    ],
  },
];

const sentencesOf = (text) => text.split(/(?<=[.!?])\s+|\n+/).filter(Boolean);

export function detectStatus(text) {
  const sentences = sentencesOf(text);
  for (const rule of STATUS_RULES) {
    const hit = sentences.some(
      (s) => rule.patterns.some((p) => p.test(s)) && (rule.unconditional || !CONDITIONAL.test(s)),
    );
    if (hit) return rule.status;
  }
  return null;
}

// ---- name extraction -----------------------------------------------------------------

/** Lower-case words allowed inside a name ("Bank of America", "Research & Development"). */
const CONNECTORS = new Set(['of', 'and', '&', '-', '/', 'de', 'la', 'the']);
/** Capitalised words that end a name (start of the next sentence/clause). */
const STOP_WORDS = new Set([
  'we', 'our', 'you', 'your', 'i', 'thank', 'thanks', 'please', 'hi', 'hello', 'dear', 'unfortunately',
  'regards', 'best', 'this', 'that', 'it', 'if', 'as', 'via', 'team',
]);
const ROLE_WORDS = /^(role|position|opening|job|vacancy|opportunity|post)s?$/i;

/** Reads a run of capitalised words from the start of `text` (same line, max `max` words). */
export function nameRun(text, max = 6) {
  const words = [];
  let rest = text;
  while (words.length < max) {
    const m = rest.match(/^[ \t]*([^\s,!?;:()"“”<>|[\]]+)/);
    if (!m) break;
    let word = m[1];
    const endsSentence = /\.$/.test(word) && !/^[A-Z]\.$/.test(word);
    word = word.replace(/[.'’]+$/, '');
    const lower = word.toLowerCase();
    const capital = /^[A-Z0-9]/.test(word);
    if (!word || STOP_WORDS.has(lower)) break;
    if (!capital && !(words.length && CONNECTORS.has(lower))) break;
    if (ROLE_WORDS.test(word) && words.length) break;
    words.push(word);
    rest = rest.slice(m[0].length);
    if (endsSentence) break;
  }
  while (words.length && CONNECTORS.has(words.at(-1).toLowerCase())) words.pop();
  return { name: words.join(' '), rest };
}

const nextWord = (rest) => rest.match(/^[ \t]*([A-Za-z]+)/)?.[1] ?? '';

/** Applicant tracking systems, job boards and mail hosts: never the employer. */
const PLATFORMS =
  /^(workday|myworkday|greenhouse|greenhouse-mail|lever|smartrecruiters|icims|taleo|successfactors|jobvite|ashby|ashbyhq|workable|workablemail|bamboohr|breezy|recruitee|teamtailor|personio|jazzhr|applytojob|linkedin|indeed|glassdoor|ziprecruiter|monster|jobstreet|jobsdb|seek|gmail|googlemail|yahoo|outlook|hotmail|icloud|oraclecloud|myworkdayjobs|hire|careers?)$/i;

const GENERIC_SENDER_WORDS =
  /\b(recruiting|recruitment|recruiter|careers?|talent(\s+acquisition)?|hiring(\s+team)?|human\s+resources|hr|jobs?|people|team|no-?reply|do-?not-?reply|notifications?|via\s+\w+)\b/gi;

const LEGAL_SUFFIX = /[\s,]+(inc|llc|ltd|limited|pte|plc|gmbh|corp|co|s\.?a|b\.?v|ag|pty)\.?$/i;

export function cleanCompany(name) {
  let n = (name ?? '').replace(/\s+/g, ' ').trim();
  while (LEGAL_SUFFIX.test(n)) n = n.replace(LEGAL_SUFFIX, '').trim();
  if (n.length < 2 || n.length > 80) return null;
  if (PLATFORMS.test(n.replace(/\s+/g, '')) || STOP_WORDS.has(n.toLowerCase())) return null;
  return n;
}

const COMPANY_LEADS = [
  /\b(?:applying|applied|apply)\s+(?:to|at|with)\s+/gi,
  /\bapplication\s+(?:to|with|at)\s+/gi,
  /\bapplication\s+was\s+(?:sent|viewed)\s+(?:to|by)\s+/gi,
  /\binterest(?:ed)?\s+in\s+(?:joining\s+|working\s+(?:at|with|for)\s+)?/gi,
  /\b(?:role|position|job|opening|opportunity|vacancy)\s+(?:at|with)\s+/gi,
  /\b(?:careers?|team|everyone)\s+at\s+/gi,
  /\b(?:on\s+behalf\s+of|joining)\s+/gi,
];

function companyFromText(text) {
  for (const lead of COMPANY_LEADS) {
    for (const m of text.matchAll(lead)) {
      const { name, rest } = nameRun(text.slice(m.index + m[0].length), 5);
      // "interest in the Data Analyst position" names the role, not the company.
      if (!name || ROLE_WORDS.test(nextWord(rest))) continue;
      const company = cleanCompany(name);
      if (company) return company;
    }
  }
  return null;
}

/** Parses `"Display Name" <local@domain>` into its parts. */
export function parseSender(from = '') {
  const m = from.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  const address = (m ? m[2] : from).trim().toLowerCase();
  const display = (m ? m[1] : '').trim();
  const [local = '', domain = ''] = address.split('@');
  return { display, local, domain };
}

function domainName(domain) {
  const labels = domain.split('.').filter(Boolean);
  if (labels.length < 2) return null;
  let i = labels.length - 2;
  if (labels.length >= 3 && /^(co|com|org|net|ac|gov|edu)$/.test(labels[i])) i -= 1;
  return labels[i];
}

const titleCase = (s) => s.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function companyFromSender(from) {
  const { display, local, domain } = parseSender(from);
  const root = domainName(domain);

  // Workday sends from <company>@myworkday.com.
  if (/myworkday/i.test(domain) && local && !/reply|notification|workday/i.test(local)) {
    return cleanCompany(titleCase(local));
  }

  // "Stripe Recruiting" / "Globex Hiring Team" -> "Stripe" / "Globex".
  const stripped = display.replace(GENERIC_SENDER_WORDS, ' ').replace(/[|@\-–—,:]+/g, ' ').replace(/\s+/g, ' ').trim();
  const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (stripped && stripped !== display) {
    const company = cleanCompany(stripped);
    if (company) return company;
  }
  // Display name that is just the employer's name ("Stripe <no-reply@stripe.com>").
  if (display && root && squash(display) === squash(root)) return cleanCompany(display);

  if (root && !PLATFORMS.test(root)) return cleanCompany(titleCase(root));
  return null;
}

const ROLE_LEADS = [
  { lead: /\b(?:position|role|post)\s+of\s+/gi },
  { lead: /\b(?:application|applying|applied|apply)\s+for\s+(?:the\s+|a\s+|an\s+)?(?:(?:position|role|post)\s+of\s+)?/gi },
  { lead: /\b(?:for|as|to)\s+(?:the|a|an|our)\s+(?:(?:position|role)\s+of\s+)?/gi, needsRoleWord: true },
  { lead: /\b(?:job\s+title|position|role|job)\s*:\s*/gi },
  { lead: /\binterest\s+in\s+(?:the\s+|our\s+)?/gi, needsRoleWord: true },
];

function roleFromText(text, company) {
  for (const { lead, needsRoleWord } of ROLE_LEADS) {
    for (const m of text.matchAll(lead)) {
      const { name, rest } = nameRun(text.slice(m.index + m[0].length), 8);
      if (!name || name.length < 2 || name.length > 100) continue;
      const after = nextWord(rest);
      if (needsRoleWord && !ROLE_WORDS.test(after)) continue;
      // "applied for X at Y": X is the role only when it isn't the company itself.
      if (company && name.toLowerCase() === company.toLowerCase()) continue;
      if (ROLE_WORDS.test(name) || STOP_WORDS.has(name.toLowerCase())) continue;
      return name;
    }
  }
  return null;
}

// ---- summary --------------------------------------------------------------------------

export function summarize(status, company, role) {
  const forRole = role ? ` for ${role}` : '';
  switch (status) {
    case 'Applied': return `${company} confirmed the application${forRole}.`;
    case 'Screening': return `${company} wants to set up a screening call${forRole}.`;
    case 'Assessment': return `${company} sent an assessment${forRole}.`;
    case 'Interview': return `${company} is arranging an interview${forRole}.`;
    case 'Offer': return `${company} made an offer${forRole}.`;
    case 'Rejected': return `${company} is not moving forward with the application${forRole}.`;
    case 'Withdrawn': return `The application to ${company}${forRole} was withdrawn.`;
    default: return '';
  }
}

const NOT_JOB = (summary) => ({ is_job_application: false, company: null, role: null, status: null, summary });

/** Job alerts and newsletters: never about one of the user's applications. */
export const isAlertEmail = ({ from = '', subject = '' } = {}) => ALERT_SUBJECT.test(subject) || ALERT_SENDER.test(from);

export function classifyByRules({ from = '', subject = '', body = '' } = {}) {
  if (isAlertEmail({ from, subject })) return NOT_JOB('Job alert or newsletter.');

  const text = `${subject}\n${body}`;
  if (!JOB_CONTEXT.test(text)) return NOT_JOB('No job application keywords found.');

  const status = detectStatus(text);
  if (!status) return NOT_JOB('No application status keywords found.');

  const company = companyFromText(text) ?? companyFromSender(from);
  if (!company) return NOT_JOB(`Looks like a ${status} email, but the company could not be identified.`);

  const role = roleFromText(text, company);
  return { is_job_application: true, company, role, status, summary: summarize(status, company, role) };
}

export function createRuleClassifier() {
  return {
    model: 'rules',
    async classify(email) {
      return classifyByRules(email);
    },
  };
}
