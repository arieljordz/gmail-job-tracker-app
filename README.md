# Job Application Tracker

Track job applications and automatically import application updates (confirmations, assessments, interviews, offers, rejections) from Gmail, using the Gmail API (read-only) and Claude for email classification.

> **Status:** Milestone 3 (Applications CRUD) — Google sign-in, JWT cookie sessions, encrypted refresh-token storage, applications API, table view and add/edit form. Kanban, Gmail sync and dashboards arrive in later milestones.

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
| GET | `/api/applications/:id` | Read one application |
| PATCH | `/api/applications/:id` | Update fields; a status change writes a `StatusEvent` |
| DELETE | `/api/applications/:id` | Delete an application and its status events |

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

## Anthropic setup (needed from Milestone 5)

1. Sign in at <https://console.anthropic.com/>.
2. Add billing/credits under **Plans & Billing** if your account has none.
3. Open **API Keys → Create Key**, name it (e.g. "job-tracker-local") and copy the key (it's shown only once).
4. Put it in `.env` on the **server** only:

   ```env
   ANTHROPIC_API_KEY=sk-ant-...
   ANTHROPIC_MODEL=claude-haiku-5-5
   ```

`ANTHROPIC_MODEL` is configurable; the default is `claude-haiku-5-5`.

## Security notes

- Gmail access is **read-only** (`gmail.readonly`); no send/modify/delete scopes are ever requested.
- Full email bodies are never stored, only subject, extracted fields and a short summary.
- Google refresh tokens will be encrypted at rest with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`).
- Never commit `.env`; it is git-ignored. `.env.example` contains placeholders only.
