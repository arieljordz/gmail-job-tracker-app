import cron from 'node-cron';
import { env } from '../config/env.js';

/**
 * Periodic Gmail sync for every connected user (default every 6 hours).
 *
 * Run the scheduler in exactly one backend process: set SYNC_CRON_ENABLED=false
 * on any additional API instances. The per-user atomic lock in gmailSync.js
 * still prevents overlapping syncs if two schedulers ever fire together, but
 * one scheduler avoids duplicate work.
 */
export function startSyncCron(gmailSync, { expression = env.SYNC_CRON } = {}) {
  if (!env.SYNC_CRON_ENABLED) {
    console.log('[cron] Gmail sync scheduler disabled (SYNC_CRON_ENABLED=false)');
    return null;
  }
  if (!cron.validate(expression)) {
    throw new Error(`Invalid SYNC_CRON expression: "${expression}"`);
  }

  let running = false;
  const task = cron.schedule(expression, async () => {
    if (running) return; // previous run still going
    running = true;
    try {
      const summary = await gmailSync.syncAllUsers();
      console.log(`[cron] Gmail sync: ${summary.succeeded}/${summary.users} users synced, ${summary.failed} failed`);
    } catch (err) {
      console.error('[cron] Gmail sync run failed:', err.message);
    } finally {
      running = false;
    }
  });

  console.log(`[cron] Gmail sync scheduled: "${expression}"`);
  return task;
}
