import { env } from '../config/env.js';
import { ensureUpcomingSchedulesForPatients } from './scheduleService.js';
import { processDueAndOverdueReminders } from './reminderService.js';

let workerTimer = null;
let runningCycle = false;

export async function runBackgroundCareCycle(now = new Date()) {
  if (runningCycle) return { skipped: true };
  runningCycle = true;
  try {
    const scheduleSummary = await ensureUpcomingSchedulesForPatients(
      null,
      env.defaultScheduleHorizonDays,
      now
    );
    const reminderSummary = await processDueAndOverdueReminders(now);
    return {
      skipped: false,
      scheduleSummary,
      reminderSummary,
    };
  } catch (err) {
    console.error('[BackgroundWorker] Cycle error:', err.message);
    return { skipped: false, error: err.message };
  } finally {
    runningCycle = false;
  }
}

export function startBackgroundWorkers() {
  if (!env.enableBackgroundWorkers || workerTimer) {
    return;
  }

  // Run an initial catch-up cycle immediately after boot/restart
  runBackgroundCareCycle().catch(() => {});

  workerTimer = setInterval(() => {
    runBackgroundCareCycle().catch(() => {});
  }, Math.max(5000, env.backgroundWorkerIntervalMs));

  if (typeof workerTimer.unref === 'function') {
    workerTimer.unref();
  }
}

export function stopBackgroundWorkers() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
