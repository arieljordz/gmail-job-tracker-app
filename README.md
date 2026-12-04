# Job Application Tracker

Track job applications and automatically import application updates (confirmations, assessments, interviews, offers, rejections) from Gmail, using the Gmail API (read-only). Emails are classified with free keyword rules by default, or with Claude if you add an Anthropic API key.

> **Status:** Milestones 1–6 done: Google sign-in, applications CRUD with table view and CSV export, Kanban board with drag-and-drop and a detail drawer with status history, **Gmail auto-import** (Sync now + every 6 hours), and the **dashboard, follow-up reminders and account settings**. Polish and deployment (Milestone 7) is still to come.

## How Gmail auto-import works

1. **Search.** Gmail is searched (read-only) for likely application emails: "thank you for applying", "interview", "unfortunately", "offer letter", and so on, excluding the Promotions and Social tabs. The first sync covers the last `SYNC_HISTORY_DAYS` (180) days; later syncs search from the last successful sync (with a one-hour overlap).
2. **Skip what's done.** Message ids already recorded in `ProcessedEmail` are skipped, so every email is processed once.
3. **Read.** Each new message is fetched; the body is extracted (plain text preferred, HTML stripped otherwise) and truncated to 6,000 characters. Bodies are only held in memory and never stored.
4. **Classify.** Each email is checked for whether it is about one of your applications, and company, role and status are extracted. Job alerts and newsletters are ignored. The company comes from the email text first, then the sender (never Workday, Greenhouse, LinkedIn and other platforms that send on behalf of employers). Two classifiers are available:
   - **Keyword rules (default, free, offline).** Used when `ANTHROPIC_API_KEY` is empty. Recognises common phrasings ("thank you for applying to X", "unfortunately… other candidates", "invite you to an interview", "online assessment", "offer letter"). A sentence that is only hypothetical ("if selected, we will schedule an interview") doesn't move the status. Emails whose company can't be found are skipped. Expect misses on unusual wording, and check new **Needs review** entries.
   - **Claude (optional, more accurate).** Used when `ANTHROPIC_API_KEY` is set (`ANTHROPIC_MODEL`, default `claude-haiku-5-5`). It also ignores cold recruiter outreach and handles unusual wording. At most 5 emails are classified at once.
5. **Apply, oldest first.** The email is matched to an existing application by company + role (case-insensitive). If the role is unknown, it matches the company's most recently updated open application. Unmatched emails create a new application marked **Needs review**. Statuses only move forward (Applied → Screening → Assessment → Interview → Offer → Rejected/Withdrawn); whichever of Rejected/Withdrawn comes first is kept. Each email adds a timeline event with its subject and a one-line summary.
6. **Errors.** Gmail calls retry with exponential backoff on 429/5xx (the Anthropic SDK does the same for Claude). An email whose Claude reply can't be parsed is recorded as `error` and not retried. Emails that failed for transient reasons are retried on the next sync. If Google reports the token revoked, Gmail is marked disconnected.

Only one sync runs per user at a time (atomic lock on the user document; a lock older than 30 minutes is treated as abandoned). The scheduler (`SYNC_CRON`, default every 6 hours) must run in a single API process: set `SYNC_CRON_ENABLED=false` on any additional instances.

## Board and details

- **Board** (`/board`, the default page): one column per status. Drag a card to another column to change its status; the card moves immediately and snaps back with an error toast if the server rejects the change. Keyboard: Tab to a card, **Space** to pick it up, arrow keys to move, **Space** to drop, **Escape** to cancel; **Enter** opens it. Search and a "Needs review only" filter narrow the cards.
- **Detail drawer**: click a card (or a company name in the table) to open it. The URL gets `?app=<id>`, so it can be linked and survives a refresh. It has a status picker, **Mark as reviewed** for Gmail imports, delete, the status history (with the subject and summary of the emails that caused each change), and an edit form for every other field. Saving sends only the fields you changed, so a status changed elsewhere is never overwritten.

## Dashboard, follow-ups and settings

- **Dashboard** (`/dashboard`): total applications, response rate, applications in progress, follow-ups due, applications per week (last 12 weeks, by applied date, weeks start Monday UTC), and counts by status and by source.
- **Response rate** is the spec's definition: applications whose status is beyond **Applied** (Screening, Assessment, Interview, Offer, Rejected *and* Withdrawn) divided by all applications.
- **Follow-ups**: an application still at **Applied** whose last update (any change, including a Gmail import) is older than *N* days gets a "Follow up" badge on the board and in the table, and is listed on the dashboard. *N* defaults to 14 and is set in **Settings → Follow-up reminders**.
- **CSV export**: **Export CSV** on the Applications page downloads every application matching the current filters and sort (up to 10,000). Cells starting with `=`, `+`, `-` or `@` are prefixed with `'` so spreadsheets don't run them as formulas.
- **Delete my account and data** (Settings): after typing `DELETE`, revokes the Google token and deletes all of your applications, status events, processed-email records and your user record, then signs you out. Refused with 409 while a Gmail sync is running.

## API (so far)

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness + DB readiness (503 if MongoDB is down) |
| GET | `/api/auth/google` | Begin Google OAuth (sets a short-lived `oauth_state` cookie) |
| GET | `/api/auth/google/callback` | Verify state, store encrypted refresh token, set session cookie, redirect to the client |
| GET | `/api/auth/me` | Current user (`401` when signed out) |
| POST | `/api/auth/logout` | Clear the session cookie |
| DELETE | `/api/auth/gmail` | Revoke the Google token and delete it |
| GET | `/api/applications` | List the user's applications (filters below) |
| POST | `/api/applications` | Create a manual application (writes an initial `StatusEvent`) |
| GET | `/api/applications/board` | Every application for the Kanban board, most recently updated first: `{ items, truncated }` (capped at 1,000) |
| GET | `/api/applications/:id` | Read one application |
| PATCH | `/api/applications/:id` | Update fields; a status change writes a `StatusEvent` |
| PATCH | `/api/applications/:id/status` | Change status (`{ status }`) and write a manual `StatusEvent`; no event if unchanged. Manual moves may go in any direction |
| GET | `/api/applications/:id/events` | Status timeline, newest first (Gmail events include the email subject and summary) |
| DELETE | `/api/applications/:id` | Delete an application and its status events |
| POST | `/api/sync/gmail` | Run a Gmail sync now; returns `{ scanned, newEmails, created, updated, skipped, errors }` (rate-limited, 409 if one is already running) |
| GET | `/api/sync/status` | Last sync time, whether a sync is running, and the latest result |
| GET | `/api/stats` | Dashboard data: `{ total, byStatus, responded, responseRate, needsReview, perWeek, bySource, followUps }` |
| GET | `/api/applications/export.csv` | CSV download; same query parameters as `GET /api/applications` (paging ignored) |
| PATCH | `/api/account/settings` | Update settings: `{ followUpDays }` (1–365) |
| DELETE | `/api/account` | Body `{ "confirm": "DELETE" }`. Revoke Google access and delete all of the user's data (rate-limited) |

`GET /api/applications` query parameters (all optional, validated with Zod):

| Param | Example | Notes |
|---|---|---|
| `status` | `Applied,Interview` | One or more statuses (comma-separated or repeated) |
| `source` | `LinkedIn` | One or more sources |
| `q` | `stripe` | Case-insensitive text search over company, role, location, notes, tags, contact name |
| `from`, `to` | `2026-11-01` | Applied-date range, inclusive (date-only values are whole UTC days) |
| `needsReview` | `true` | Only Gmail imports awaiting review |
| `sort` | `-appliedAt` | `appliedAt`, `company`, `role`, `status` (pipeline order), `source`, `createdAt`, `updatedAt`; `-` = descending |
| `page`, `limit` | `2`, `20` | `limit` max 100 |

Response: `{ items, page, limit, total, totalPages }`. Every query is scoped to the signed-in user; another user's application id returns `404`.

State-changing requests (`POST/PUT/PATCH/DELETE`) must carry an `Origin` (or `Referer`) matching `CLIENT_URL`; others get `403 FORBIDDEN_ORIGIN`. OAuth and disconnect routes are rate-limited to 30 requests per 15 minutes per IP.

## Repository layout

```text
.
├── server/            Express API (Node 20+, ES modules, Mongoose)
│   ├── src/
│   │   ├── config/        env validation (Zod) and MongoDB connection
│   │   ├── models/        Mongoose models            (Milestone 2+)
│   │   ├── routes/        REST routes under /api
│   │   ├── controllers/                              (Milestone 2+)
│   │   ├── middleware/    errorHandler (+ requireAuth, validate later)
│   │   ├── services/      gmailSync, emailClassifier, crypto (later)
│   │   ├── jobs/          node-cron jobs             (Milestone 5)
│   │   ├── app.js         Express app factory (used by tests)
│   │   └── server.js      process entry point
│   └── tests/         Jest + Supertest
├── client/            React 18 + Vite + Tailwind CSS v4
│   └── src/ (api, components, pages, hooks, lib)
├── .env.example       documented environment variables (placeholders only)
└── package.json       root dev scripts
```

## Prerequisites

- **Node.js 20+** (`node -v`)
- **MongoDB**, either:
  - local MongoDB Community Server running on `mongodb://127.0.0.1:27017`, or
  - a free **MongoDB Atlas** cluster (put its `mongodb+srv://…` connection string in `MONGODB_URI`).

## Local development

### 1. Configure environment

```bash
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
```

The defaults for `PORT`, `CLIENT_URL` and `MONGODB_URI` work with a local MongoDB. Sign-in additionally needs `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY` and the three `GOOGLE_*` values (see [Google Cloud setup](#google-cloud-setup-needed-from-milestone-2)); until they are set, "Sign in with Google" shows a "not configured" message. Generate the secrets with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # TOKEN_ENCRYPTION_KEY (64 hex chars)
```

The server reads the single `.env` at the repository root. All variables are server-side; nothing secret is exposed to the client bundle.

### 2. Install dependencies

```bash
npm run install:all
```

(Installs the root tooling, `server/` and `client/` separately.)

### 3. Run

Both at once from the root:

```bash
npm run dev
```

Or in two terminals:

```bash
npm run dev --prefix server     # API on http://localhost:5000
npm run dev --prefix client     # UI  on http://localhost:5173
```

The Vite dev server proxies `/api/*` to the API, so the browser talks to a single origin.

### 4. Verify

- <http://localhost:5000/api/health> → `{"status":"ok","db":"connected",…}` (HTTP 503 with `"status":"degraded"` if MongoDB is down).
- <http://localhost:5173> → app shell with navigation and a green **API & DB online** badge.

### 5. Test

```bash
npm test
```

Runs the Jest + Supertest suite in `server/`. Google is replaced by an injected fake, and auth tests run against an in-memory MongoDB (`mongodb-memory-server`, which downloads a MongoDB binary once on first run and caches it). The small DB integration test uses a separate `job_application_tracker_test` database on your local MongoDB, drops it afterwards, and skips itself if MongoDB isn't reachable.

### Session cookies on localhost

The session cookie is `httpOnly`, `SameSite=Lax` and `Secure`. Chrome, Edge and Firefox accept `Secure` cookies on `http://localhost`; if your browser (e.g. Safari) doesn't, set `COOKIE_SECURE=false` in `.env` for local development only.

## Google Cloud setup (needed from Milestone 2)

1. Go to <https://console.cloud.google.com/> and **create a project** (e.g. "Job Tracker").
2. **APIs & Services → Library**, search for **Gmail API** and click **Enable**.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform):
   - User type: **External**.
   - Fill in the app name and your support email.
   - Leave the app in **Testing** publishing status during development.
   - Under **Data access / Scopes**, add `openid`, `email`, `profile` and `https://www.googleapis.com/auth/gmail.readonly`.
4. Under **Audience → Test users**, **add your own Gmail address**. Only listed test users can sign in while the app is in Testing.
5. **APIs & Services → Credentials → Create credentials → OAuth client ID**, application type **Web application**.
6. Under **Authorized redirect URIs**, add exactly:

   ```text
   http://localhost:5000/api/auth/google/callback
   ```

7. Click **Create**. The dialog shows the **Client ID** and **Client secret** (you can also open the client later from **Credentials** to view or download them). Copy them into `.env`:

   ```env
   GOOGLE_CLIENT_ID=xxxxxxxx.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=xxxxxxxx
   GOOGLE_REDIRECT_URI=http://localhost:5000/api/auth/google/callback
   ```

> In Testing mode Google refresh tokens expire after 7 days, so you will need to reconnect Gmail weekly until the app is verified/published.

## Anthropic setup (optional)

1. Sign in at <https://console.anthropic.com/>.
2. Add billing/credits under **Plans & Billing** if your account has none.
3. Open **API Keys → Create Key**, name it (e.g. "job-tracker-local") and copy the key (it's shown only once).
4. Put it in `.env` on the **server** only:

   ```env
   ANTHROPIC_API_KEY=sk-ant-...
   ANTHROPIC_MODEL=claude-haiku-5-5
   ```

`ANTHROPIC_MODEL` is configurable; the default is `claude-haiku-5-5` (Claude Haiku 5.5: $0.10 / $0.50 per million input/output tokens), which is plenty for classifying short emails. As a rough estimate, a first sync of ~300 candidate emails (up to 6,000 characters each) costs on the order of $0.05–$0.20; later syncs only send new emails. Restart the server after changing `.env`.

Without `ANTHROPIC_API_KEY`, sync uses the free keyword rules instead. The Claude API is billed separately from a Claude Pro/Max subscription (prepaid credits in the Anthropic Console).

## Security notes

- Gmail access is **read-only** (`gmail.readonly`); no send/modify/delete scopes are ever requested.
- Full email bodies are never stored, only subject, extracted fields and a short summary.
- Google refresh tokens will be encrypted at rest with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`).
- Never commit `.env`; it is git-ignored. `.env.example` contains placeholders only.
