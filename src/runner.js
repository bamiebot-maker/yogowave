import 'dotenv/config';
import { runSchedulerTick } from './scheduler.js';

const dryRun = process.argv.includes('--dry-run');

try {
  const summary = await runSchedulerTick({ dryRun });
  console.log(JSON.stringify(summary, null, 2));
} catch (err) {
  console.error('Scheduler runner failed:', err);
  process.exitCode = 1;
}
