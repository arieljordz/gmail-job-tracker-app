import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Single .env at the repository root. Existing process env vars take precedence.
dotenv.config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

/**
 * Milestone 1 only needs the server/database variables. Auth, Gmail and
 * Anthropic secrets are parsed here so their format is checked early, but they
 * become mandatory in the milestone that first uses them.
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
  ANTHROPIC_API_KEY: optionalString,
  ANTHROPIC_MODEL: z.string().trim().default('claude-haiku-5-5'),
  SYNC_CRON: z.string().trim().default('0 */6 * * *'),
});

function loadEnv() {
  const raw = { ...process.env };
  // Treat the .env.example placeholders as "not configured" rather than invalid.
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
  return Object.freeze(parsed.data);
}

export const env = loadEnv();
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
