import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env, isProduction } from './config/env.js';
import healthRouter from './routes/health.js';
import { createAuthRouter } from './routes/auth.js';
import applicationsRouter from './routes/applications.js';
import { createSyncRouter } from './routes/sync.js';
import statsRouter from './routes/stats.js';
import { createAccountRouter } from './routes/account.js';
import { googleAuth as defaultGoogleAuth } from './services/googleAuth.js';
import { createGmailSync } from './services/gmailSync.js';
import { createEmailViewer } from './services/emailViewer.js';
import { createEmailRouter } from './routes/emails.js';
import { originCheck } from './middleware/originCheck.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

const DEFAULT_LIMITS = {
  auth: 30, // OAuth + Gmail disconnect, per IP per 15 minutes
  session: 300, // /me and logout, per IP per 15 minutes
  sync: 10, // manual Gmail syncs, per IP per 15 minutes
  emailView: 60, // full emails fetched from Gmail, per user per minute
};

/**
 * Builds the Express app without starting a listener (so tests can use Supertest).
 * External integrations are injectable so tests never hit Google.
 */
export function createApp({
  googleAuth = defaultGoogleAuth,
  gmailSync = createGmailSync(),
  emailViewer = createEmailViewer(),
  limits = {},
} = {}) {
  const app = express();
  const allLimits = { ...DEFAULT_LIMITS, ...limits };

  app.disable('x-powered-by');
  // Behind Render/Railway's proxy (and Vercel's rewrite) in production, so req.ip and secure cookies work.
  if (isProduction) app.set('trust proxy', env.TRUST_PROXY);

  app.use(helmet());
  app.use(
    cors({
      origin: env.CLIENT_URL,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api', originCheck);

  app.use('/api/health', healthRouter);
  app.use('/api/auth', createAuthRouter({ googleAuth, limits: allLimits }));
  app.use('/api/applications', createEmailRouter({ emailViewer, limits: allLimits }));
  app.use('/api/applications', applicationsRouter);
  app.use('/api/sync', createSyncRouter({ gmailSync, limits: allLimits }));
  app.use('/api/stats', statsRouter);
  app.use('/api/account', createAccountRouter({ googleAuth, limits: allLimits }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
