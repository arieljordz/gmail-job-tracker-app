import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * In-memory MongoDB per test file: no local database or network service needed
 * (the binary is downloaded once and cached by mongodb-memory-server).
 */
let server;

export async function startMemoryDb() {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri(), { dbName: 'test' });
  await mongoose.connection.syncIndexes();
}

export async function clearMemoryDb() {
  const { collections } = mongoose.connection;
  await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
}

export async function stopMemoryDb() {
  await mongoose.disconnect();
  await server?.stop();
}
