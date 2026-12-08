import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Env file in the server folder: .env.production when NODE_ENV=production,
// otherwise .env. A missing file is fine (hosts like Render set real env vars),
// and existing process env vars always take precedence.
const envFile = process.env.NODE_ENV === 'production' ? '.env.production' : '.env';
dotenv.config({ path: path.resolve(__dirname, '../..', envFile), quiet: true });

/**
 * Auth and Gmail secrets are optional at parse time so tests and local setup
 * can start without them; AUTH_KEYS lists the ones sign-in needs (mandatory in
 * production).
 */
const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  CLIENT_URL: z.url().default('http://localhost:5173'),
  MONGODB_URI: z
    .string()
    .regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must start with mongodb:// or mongodb+srv://')
    .default('mongodb://127.0.0.1:27017/job_application_tracker'),

  JWT_SECRET: optionalString,
  TOKEN_ENCRYPTION_KEY: optionalString.refine(
    (v) => v === undefined || /^[0-9a-fA-F]{64}$/.test(v),
    'TOKEN_ENCRYPTION_KEY must be 64 hexadecimal characters (32 bytes)',
  ),
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GOOGLE_REDIRECT_URI: optionalString,
  SYNC_CRON: z.string().trim().default('0 */6 * * *'),
  // Run the scheduler in exactly one API process; set false on extra instances.
  SYNC_CRON_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  SYNC_HISTORY_DAYS: z.coerce.number().int().min(1).max(3650).default(180),

  // Email classifier: keyword rules (default, works anywhere) or a local Ollama
  // model. Set CLASSIFIER=ollama only where Ollama runs (your own PC).
  CLASSIFIER: z.enum(['rules', 'ollama']).default('rules'),
  OLLAMA_URL: z.url().default('http://127.0.0.1:11434'),
  OLLAMA_MODEL: z.string().trim().min(1).default('qwen2.5:3b'),
  // Model layers on the GPU; 0 = CPU only (e.g. when the GPU driver is too old). Unset: Ollama decides.
  OLLAMA_NUM_GPU: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().min(0).optional()),
  // Most emails the keyword rules turned away that one Ollama sync re-reads.
  OLLAMA_RECHECK_LIMIT: z.coerce.number().int().min(0).max(1000).default(100),

  // Session cookie. `secure` works on http://localhost in Chrome/Firefox/Edge;
  // set COOKIE_SECURE=false only if a local browser (e.g. Safari) rejects it.
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  // Production only: number of reverse proxies in front of the API, so req.ip
  // (used for rate limiting) is the visitor's address. 1 = Render/Railway alone;
  // 2 = behind the Vercel /api rewrite as well.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
});

/** Variables the Google sign-in flow cannot work without. */
export const AUTH_KEYS = [
  'JWT_SECRET',
  'TOKEN_ENCRYPTION_KEY',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REDIRECT_URI',
];

function loadEnv() {
  const raw = { ...process.env };
  // Treat "replace_with_..." placeholders as "not configured" rather than invalid.
  for (const key of ['JWT_SECRET', 'TOKEN_ENCRYPTION_KEY']) {
    if (raw[key]?.startsWith('replace_with_')) delete raw[key];
  }

  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  const data = parsed.data;
  if (data.NODE_ENV === 'production') {
    const missing = AUTH_KEYS.filter((key) => !data[key]);
    if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
    if (data.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  }
  return Object.freeze(data);
}

export const env = loadEnv();
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

/** Returns the names of the given variables that are not configured. */
export function missingEnv(keys) {
  return keys.filter((key) => !env[key]);
}
