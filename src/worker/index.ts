/**
 * Background worker process (run separately from the web server: `npm run worker`).
 * All schedules are in IST. Each job is idempotent; reminders carry dedupe keys so a re-run never double-sends.
 */
import cron from "node-cron";
import { JOBS } from "./jobs";

const TZ = "Asia/Kolkata";
const schedule: [string, keyof typeof JOBS][] = [
  ["15 6 * * *", "membership-daily"],      // 06:15 – expiries, renewals, reminders, late fees, birthdays
  ["*/15 * * * *", "attendance-close"],    // every 15 min – auto-close sessions after closing time
  ["*/30 * * * *", "tenant-stats"],        // platform dashboard aggregates
  ["0 2 * * *", "cleanup"],                // expired sessions/OTPs, old scan logs
  ["30 9 * * *", "subscriptions"],         // SaaS subscription expiry & reminders
  ["0 6,9,12,15,18,21 * * *", "news-collect"], // news collection + AI enrichment
  ["30 19 * * *", "quiz-daily"],           // daily quiz drafts (for editor review)
  ["0 20 * * 0", "quiz-weekly"],           // weekly revision test (Sundays)
  ["30 1 * * *", "backup"],                // nightly pg_dump of every database
];

const running = new Set<string>();
async function exec(name: keyof typeof JOBS) {
  if (running.has(name)) { console.log(`[worker] ${name} still running, skipping`); return; }
  running.add(name);
  const started = Date.now();
  try {
    const out = await JOBS[name]();
    console.log(`[worker] ${name} ok in ${Date.now() - started}ms`, JSON.stringify(out).slice(0, 500));
  } catch (e) {
    console.error(`[worker] ${name} failed`, e);
  } finally { running.delete(name); }
}

const once = process.argv.find((a) => a.startsWith("--run="))?.slice(6);
if (once) {
  exec(once as keyof typeof JOBS).then(() => process.exit(0));
} else {
  for (const [expr, name] of schedule) cron.schedule(expr, () => void exec(name), { timezone: TZ });
  console.log(`[worker] started with ${schedule.length} schedules (${TZ})`);
  void exec("tenant-stats");
}
