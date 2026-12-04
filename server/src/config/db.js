import mongoose from 'mongoose';
import { env, isProduction } from './env.js';

mongoose.set('strictQuery', true);

const STATES = ['disconnected', 'connected', 'connecting', 'disconnecting'];

export async function connectDB(uri = env.MONGODB_URI) {
  mongoose.connection.on('error', (err) => {
    console.error('[db] connection error:', err.message);
  });
  mongoose.connection.on('disconnected', () => {
    console.warn('[db] disconnected');
  });

  await mongoose.connect(uri, {
    // Build indexes automatically in development; manage them explicitly in production.
    autoIndex: !isProduction,
    serverSelectionTimeoutMS: 10_000,
  });
  console.log(`[db] connected to ${mongoose.connection.host}/${mongoose.connection.name}`);
  return mongoose.connection;
}

export async function disconnectDB() {
  await mongoose.disconnect();
}

export function dbState() {
  return STATES[mongoose.connection.readyState] ?? 'unknown';
}
