# Job Application Tracker

Track job applications and automatically import application updates (confirmations, assessments, interviews, offers, rejections) from Gmail, using the Gmail API (read-only) and Claude for email classification.

> **Status:** Milestone 1 (Foundation) — monorepo scaffold, Express + MongoDB, React + Vite + Tailwind shell, health check. Authentication, CRUD, Kanban, Gmail sync and dashboards arrive in later milestones.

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

For Milestone 1 only `PORT`, `CLIENT_URL` and `MONGODB_URI` matter; the defaults work with a local MongoDB. Generate the secrets now so they're ready for Milestone 2:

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

Runs the Jest + Supertest suite in `server/`. The DB integration test uses a separate `job_application_tracker_test` database, drops it afterwards, and skips itself if MongoDB isn't reachable; no other test needs live services.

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
