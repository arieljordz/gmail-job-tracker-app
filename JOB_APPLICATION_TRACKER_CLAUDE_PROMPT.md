# Job Application Tracker — Project Specification

> **Role:** Act as a senior full-stack engineer.
>
> Build a production-quality web application that tracks job applications and automatically imports relevant application updates from Gmail.
>
> **Development workflow:** Work in the milestones listed below. After completing each milestone, stop, summarize what was built, explain how to run and test it, report any known limitations, and wait for my explicit approval before proceeding to the next milestone.

---

## 1. Technology Stack

- **Frontend:** React 18, Vite, React Router, TanStack Query, Tailwind CSS, `@dnd-kit`, Recharts, `react-hot-toast`.
- **Backend:** Node.js 20+, Express, Mongoose, Zod, Helmet, CORS, `express-rate-limit`, `cookie-parser`.
- **Database:** MongoDB (local or MongoDB Atlas).
- **Integrations:** Google OAuth 2.0 and Gmail API (`googleapis`); Anthropic API (`@anthropic-ai/sdk`) for extracting information from emails. The supplied specification names model `claude-haiku-5-5`; verify availability and keep the model configurable.
- **Scheduling:** `node-cron` for periodic Gmail synchronization.
- **Concurrency:** `p-limit` to limit concurrent Claude calls.
- **Testing:** Jest and Supertest.
- **Language:** JavaScript ES modules throughout. Use `async/await`; avoid callbacks.
- **Repository:** Monorepo with `/client`, `/server`, and a root `README.md`.

## 2. Core Features

### 2.1 Authentication and Gmail Connection

Implement Google sign-in using the server-side OAuth 2.0 authorization-code flow.

Request only these scopes:

- `openid`
- `email`
- `profile`
- `https://www.googleapis.com/auth/gmail.readonly`

Use `access_type=offline` and `prompt=consent` to obtain a refresh token.

Security requirements:

- Encrypt the Google refresh token using AES-256-GCM. The encryption key must come from an environment variable.
- Store only the encrypted token on the User document.
- Never send the refresh token or decrypted token to the frontend.
- Issue the application's own JWT session in an `httpOnly`, `secure`, `sameSite=lax` cookie.
- Implement `requireAuth` middleware.
- Protect cookie-authenticated requests with SameSite settings and an Origin check.
- Use Helmet, CORS restricted to the client origin, and rate limits on authentication and sync routes.

Required endpoints:

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/auth/google` | Begin Google OAuth |
| GET | `/api/auth/google/callback` | Handle OAuth callback and establish session |
| GET | `/api/auth/me` | Return the authenticated user |
| POST | `/api/auth/logout` | End the application session |
| DELETE | `/api/auth/gmail` | Disconnect Gmail and revoke the Google token |

### 2.2 Job Applications — Manual CRUD

Allow users to create, read, update, and delete job applications manually.

Application fields:

| Field | Description |
|---|---|
| `company` | Company or employer name |
| `role` | Job title |
| `location` | Job location or remote arrangement |
| `jobUrl` | Job posting URL |
| `source` | LinkedIn, Indeed, JobStreet, MyCareersFuture, Company site, Referral, Other |
| `salary` | `{ min, max, currency }` |
| `status` | Applied, Screening, Assessment, Interview, Offer, Rejected, Withdrawn |
| `appliedAt` | Date the application was submitted |
| `notes` | User-maintained notes |
| `contact` | `{ name, email }` |
| `followUpAt` | Planned follow-up date |
| `tags` | Array of user-defined labels |
| `origin` | `manual` or `gmail` |
| `needsReview` | Indicates a Gmail-imported record needs user review |

Every status change must create a `StatusEvent` timeline entry.

Every query and mutation involving user-owned data must be scoped by the authenticated `userId`.

### 2.3 Gmail Auto-Import — Key Feature

Create `server/src/services/gmailSync.js` (or follow the established project structure) to synchronize messages for a given user.

#### A. Gmail search

- First sync: search the configurable history window, defaulting to 180 days.
- Later syncs: search from `lastSyncedAt`.
- Paginate through all search results.
- Skip message IDs already recorded in `ProcessedEmail` for that user.

Use this Gmail query, interpolating the configured number of days:

```text
("thank you for applying" OR "thanks for applying" OR "application received" OR "we received your application" OR "your application" OR "application status" OR "unfortunately" OR "interview" OR "offer letter" OR "assessment") newer_than:{days}d -category:promotions -category:social
```

#### B. Message extraction

For each candidate message:

1. Fetch the message in `full` format.
2. Read the `From`, `Subject`, and `Date` headers.
3. Extract the body, preferring `text/plain`.
4. If plain text is unavailable, use `text/html`, remove script and style elements, and strip HTML tags.
5. Decode base64url content.
6. Truncate the extracted body to 6,000 characters.
7. Do not persist full email bodies.

#### C. Claude email classification

Create an email classifier service (for example, `server/src/services/emailClassifier.js`).

Send the relevant email content to Claude and request **JSON only**, with this structure:

```json
{
  "is_job_application": true,
  "company": "Company name or null",
  "role": "Role title or null",
  "status": "Applied",
  "summary": "Short summary of the email"
}
```

Allowed `status` values:

- `Applied`
- `Screening`
- `Assessment`
- `Interview`
- `Offer`
- `Rejected`
- `Withdrawn`

Classification rules:

- Job alerts, newsletters, recommended jobs, and recruiter cold outreach → `is_job_application: false`.
- “Thank you for applying” or “we received your application” → `Applied`.
- Online test, assessment, or take-home task → `Assessment`.
- Initial recruiter or HR call → `Screening`.
- Interview scheduling → `Interview`.
- “Unfortunately”, “not moving forward”, or “other candidates” → `Rejected`.
- Determine the company from the email text, not the sender domain. Platforms such as Workday and Greenhouse may send messages on behalf of the employer.

Parse the response defensively:

- Extract the first `{...}` JSON block if the model includes surrounding text.
- Validate the result with Zod.
- On failure, log the error and mark the email processed with `result: "error"`.

#### D. Matching and upserting applications

Process messages **oldest first**.

For each job-related email:

1. Match an existing application using case-insensitive `company + role`.
2. If the role is missing, match the company's most recently updated application that is not closed.
3. Apply the status progression rules below.
4. Create a `StatusEvent` for each relevant email, storing `gmailMessageId`, `subject`, `summary`, and the email date.
5. If no application matches, create one with:
   - `origin: "gmail"`
   - `needsReview: true`

Status ranks:

| Status | Rank |
|---|---:|
| Applied | 1 |
| Screening | 2 |
| Assessment | 3 |
| Interview | 4 |
| Offer | 5 |
| Rejected | 6 |
| Withdrawn | 6 |

Rules:

- Only move status forward; never backward.
- Never overwrite a status the user set manually unless the incoming status has a higher rank.
- Define deterministic behavior for equal-ranked terminal states (`Rejected` and `Withdrawn`) rather than silently replacing one with the other.

#### E. Processed messages, retries, and concurrency

- Save a `ProcessedEmail` record for every email checked, whether job-related or not.
- `ProcessedEmail` must have a unique compound index on `{ userId, gmailMessageId }`.
- Update `user.lastSyncedAt` and retain the latest sync result.
- Limit concurrent Claude calls to five using `p-limit`.
- Retry Gmail and Claude calls with exponential backoff for HTTP 429 and 5xx errors.
- Guard against overlapping syncs for the same user using an atomic lock update on the User document. Do not use a non-atomic read-then-write lock.

Required endpoints:

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/sync/gmail` | Run sync now; return `{ scanned, newEmails, created, updated, skipped, errors }` |
| GET | `/api/sync/status` | Return last sync time and latest sync result |

Schedule a `node-cron` job for all connected users every six hours. Use the default cron expression:

```text
0 */6 * * *
```

Ensure only the intended backend process runs the scheduler, or add distributed coordination before scaling to multiple API instances.

### 2.4 Frontend Pages and UX

- **Login:** Google sign-in button and a concise explanation of Gmail read-only access.
- **Kanban board (default):** Columns for each status. Dragging a card changes status with an optimistic TanStack Query update.
- **Application cards:** Company, role, days since applied, source badge, and a “Needs review” badge for Gmail imports.
- **Table view:** Sortable and filterable status, source, date range, and text search; pagination and CSV export.
- **Application detail drawer:** Edit all fields, show status history (including the subject and summary of emails that triggered changes), and provide “Mark as reviewed”.
- **Add application modal:** Validated manual-entry form.
- **Dashboard:** Totals by status, response rate, applications per week (bar chart), and source breakdown.
- **Settings:** Gmail connection status, “Sync now”, sync result toast, last synced time, “Disconnect Gmail”, and “Delete my account and data”.
- **Follow-ups:** Highlight applications still at `Applied` after 14 days without an update. Make the number of days configurable in Settings.
- **Global UX:** Responsive layout, light mode, dark mode, loading/empty states, accessible controls, and useful error toasts.

Response rate follows the supplied definition:

> Applications with a status beyond `Applied` divided by total applications.

Preserve this definition unless I explicitly approve a change. In particular, do not silently change which terminal statuses count.

## 3. Data Models (Mongoose)

### User

- `googleId` (unique)
- `email`
- `name`
- `avatar`
- `encryptedRefreshToken`
- `gmailConnected`
- `lastSyncedAt`
- `syncInProgress`
- `settings.followUpDays`
- timestamps

### Application

- `userId` (indexed)
- `company`
- `role`
- `location`
- `jobUrl`
- `source`
- `salary: { min, max, currency }`
- `status`
- `appliedAt`
- `notes`
- `contact: { name, email }`
- `followUpAt`
- `tags[]`
- `origin`
- `needsReview`
- timestamps
- Compound index: `{ userId, company, role }`

### StatusEvent

- `applicationId`
- `userId`
- `status`
- `date`
- `source` (`manual` or `gmail`)
- `gmailMessageId`
- `subject`
- `summary`

### ProcessedEmail

- `userId`
- `gmailMessageId`
- `result` (`job`, `not_job`, or `error`)
- `processedAt`
- Unique compound index: `{ userId, gmailMessageId }`

**Data isolation requirement:** Every query must be scoped by `userId`. A user must never be able to read or modify another user's records.

## 4. API Conventions

- REST endpoints live under `/api`.
- Validate every request body and query using Zod.
- Use one central error handler returning:

```json
{
  "error": {
    "message": "Human-readable error",
    "code": "ERROR_CODE"
  }
}
```

- `GET /api/applications` supports:
  - `status`
  - `source`
  - `q`
  - `from`
  - `to`
  - `sort`
  - `page`
  - `limit`
- `PATCH /api/applications/:id/status` changes status and writes a `StatusEvent`.
- `GET /api/stats` returns dashboard data.

## 5. Security and Privacy

- Request Gmail `gmail.readonly` only. Never request send, modify, or delete scopes.
- Never store complete email bodies. Store only the subject, extracted fields, and concise summary needed by the application.
- Encrypt refresh tokens at rest using AES-256-GCM.
- Keep secrets in `.env`; never commit populated environment files.
- Provide `.env.example` with placeholder values only.
- Use Helmet, CORS restricted to the client origin, and rate limiting on auth and sync routes.
- Protect cookie-based requests against CSRF using SameSite cookies and an Origin check.
- Delete-account flow must revoke the Google token and remove all of the user's documents.

## 6. Environment Variables

Create a `.env.example` documenting:

```env
PORT=5000
CLIENT_URL=http://localhost:5173
MONGODB_URI=mongodb://127.0.0.1:27017/job_application_tracker
JWT_SECRET=replace_with_a_long_random_secret
TOKEN_ENCRYPTION_KEY=replace_with_64_hex_characters
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:5000/api/auth/google/callback
ANTHROPIC_API_KEY=
SYNC_CRON=0 */6 * * *
```

`TOKEN_ENCRYPTION_KEY` must represent a 32-byte key encoded as 64 hexadecimal characters. Never expose server secrets in frontend variables.

## 7. Project Structure

Use this as the initial structure; adjust names only when there is a clear architectural reason.

```text
job-application-tracker/
├── server/
│   ├── src/
│   │   ├── config/          # env and database configuration
│   │   ├── models/
│   │   ├── routes/
│   │   ├── controllers/
│   │   ├── middleware/      # requireAuth, validate, errorHandler
│   │   ├── services/        # gmailSync, emailClassifier, crypto, statusRank
│   │   ├── jobs/            # cron
│   │   ├── app.js
│   │   └── server.js
│   └── tests/
├── client/
│   └── src/
│       ├── api/             # Axios instance and query hooks
│       ├── components/
│       ├── pages/
│       ├── hooks/
│       └── lib/
├── README.md
└── .env.example
```

## 8. Testing Requirements

Use Jest and Supertest for backend API tests. Mock Gmail and Anthropic clients; tests must not require live external services.

Include tests for:

- Gmail body parsing: plain text, HTML fallback, script/style removal, base64url decoding, and truncation.
- Status-rank logic and no-backward-transition behavior.
- Application matching/upsert logic.
- Application confirmation email.
- Rejection email where the role is missing.
- Workday email where the company must be extracted from the message content.
- Job alert that must be ignored.
- Duplicate Gmail message handling.
- User data isolation.
- Authentication, logout, Gmail disconnect, and account deletion.

## 9. Development Milestones — Strict Stop Points

**Do not implement all milestones in one pass.** Complete one milestone at a time. After each milestone, stop and wait for my approval.

| Milestone | Scope |
|---|---|
| 1. Foundation | Scaffold monorepo, Express + MongoDB connection, React + Vite + Tailwind shell, README setup steps, `.env.example` |
| 2. Authentication | Google OAuth login, JWT cookie sessions, User model, encrypted refresh-token storage |
| 3. Applications CRUD | CRUD API, table view, add/edit forms |
| 4. Kanban and history | Drag-and-drop board, status changes, `StatusEvent` timeline |
| 5. Gmail automation | Gmail sync service, Claude classifier, Sync now button, cron job, sample-email tests |
| 6. Dashboard and settings | Dashboard stats, follow-up reminders, CSV export, settings, account deletion |
| 7. Polish and deployment | Loading/empty states, error toasts, dark mode, accessibility, deployment notes (Render or Railway for API, Vercel for client, MongoDB Atlas) |

### Required response after each milestone

1. Summarize what was implemented.
2. List the important files created or modified.
3. Give exact commands to install, run, and test.
4. Explain how I can verify the milestone manually.
5. List incomplete items, assumptions, or known limitations.
6. **Stop and wait for my explicit approval.** Do not begin the next milestone automatically.

## 10. README Requirements

The root `README.md` must include:

### Google Cloud setup

1. Create a Google Cloud project.
2. Enable the Gmail API.
3. Configure the OAuth consent screen as **External** and keep it in **Testing** mode during development.
4. Add my Gmail account as a test user.
5. Create a **Web application** OAuth client.
6. Add this authorized redirect URI:

```text
http://localhost:5000/api/auth/google/callback
```

7. Explain where to copy the OAuth client ID and client secret.

### Anthropic setup

Explain how to create an Anthropic API key and configure `ANTHROPIC_API_KEY` on the server.

### Local development

Document how to configure MongoDB, install dependencies, run the server and client in separate terminals, and execute tests.

---

## 11. Start Here — Milestone 1 Only

Begin with **Milestone 1: Foundation**.

Before coding:

1. Inspect the existing repository and its current files.
2. Report the implementation plan briefly.
3. Identify any conflicts between the existing repository and this specification.
4. Do not overwrite or delete existing work without explaining why.

Then implement only Milestone 1:

- Scaffold the monorepo.
- Set up Express and MongoDB connection.
- Set up React + Vite + Tailwind.
- Add the root README with setup instructions.
- Add `.env.example`.
- Add sensible development scripts and a basic health-check endpoint.

At the end, provide the milestone summary, run/test instructions, and wait for my approval before starting Milestone 2.
