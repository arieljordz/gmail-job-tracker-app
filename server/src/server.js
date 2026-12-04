import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { createGmailSync } from './services/gmailSync.js';
import { startSyncCron } from './jobs/syncCron.js';
import { User } from './models/User.js';

async function main() {
  await connectDB();

  // Locks left behind by a process that died mid-sync would otherwise block
  // syncs until they expire; on a single-instance deployment they are stale.
  if (env.SYNC_CRON_ENABLED) {
    await User.updateMany({ syncInProgress: true }, { $set: { syncInProgress: false, syncLockedAt: null } });
  }

  const gmailSync = createGmailSync();
  const app = createApp({ gmailSync });
  const cronTask = startSyncCron(gmailSync);

  const server = app.listen(env.PORT, () => {
    console.log(`[server] listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = async (signal) => {
    console.log(`[server] ${signal} received, shutting down`);
    cronTask?.stop();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    // Force exit if connections do not drain in time.
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[server] failed to start:', err.message);
  process.exit(1);
});
