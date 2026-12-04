import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env, isProduction } from './config/env.js';
import healthRouter from './routes/health.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

/** Builds the Express app without starting a listener (so tests can use Supertest). */
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  // Behind Render/Railway's proxy in production, so req.ip and secure cookies work.
  if (isProduction) app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.CLIENT_URL,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.use('/api/health', healthRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
