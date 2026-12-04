import mongoose from 'mongoose';
import request from 'supertest';
import { connectDB, disconnectDB, dbState } from '../src/config/db.js';
import { createApp } from '../src/app.js';

/**
 * Integration check against a real local MongoDB. Skipped automatically when
 * none is reachable, so the suite never depends on external services.
 */
let available = false;

beforeAll(async () => {
  try {
    await connectDB(process.env.MONGODB_URI);
    available = true;
  } catch {
    available = false;
  }
}, 15_000);

afterAll(async () => {
  if (available) {
    await mongoose.connection.dropDatabase();
    await disconnectDB();
  }
});

it('connects to MongoDB and health reports ok (skips if Mongo is not running)', async () => {
  if (!available) {
    console.warn('MongoDB not reachable; skipping DB integration assertion.');
    return;
  }
  expect(dbState()).toBe('connected');
  const res = await request(createApp()).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ status: 'ok', db: 'connected' });
});
