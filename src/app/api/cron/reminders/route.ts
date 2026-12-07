import { maskPhonesIn } from "@/lib/phone";
import { refreshStaleDomains } from "@/server/domains/refresh-stale";
import { serverEnv } from "@/server/env";
import { recordHeartbeat } from "@/server/heartbeat";
import {
  ReminderMisconfiguredError,
  ReminderSmsUnavailableError,
  runReminderJob,
} from "@/server/reminders";
import { cronSecretProblem, isAuthorizedCronRequest } from "@/server/reminders-auth";

/**
 * Reminder job trigger, called every 5 minutes by pg_cron via pg_net
 * (`Authorization: Bearer {CRON_SECRET}`). See docs/features/reminders.md.
 * The proxy matcher skips /api/, so this works on any host.
 *
 *   200 {claimed, sent, failed, skippedCap, skippedPast, released}
 *   503 {error:"not_configured"}   CRON_SECRET unset, < 32 chars, or the local
 *                                  value in production (checked before auth)
 *   401 {error:"unauthorized"}     missing or wrong bearer
 *   500 {error:"misconfigured"}    production ROOT_DOMAIN unusable; nothing claimed
 *   500 {error:"sms_unavailable"}  no SMS provider; nothing claimed
 *   500 {error:"failed"}           e.g. DB error (rows claimed so far stay claimed)
 *
 * After the reminders (success or failure), the same authorized tick
 * re-checks up to 3 stale custom domains (refreshStaleDomains, M6 review
 * finding 3) if the run took < 30 s: no new check after 10 s, each check
 * capped at 10 s, so the tick ends by ~50 s (maxDuration 60). It never changes
 * the response and never throws.
 *
 * Every tick that passed the secret / auth / config checks and finished the
 * reminder run (200, even with 0 SMS) records the heartbeat ("reminders",
 * now) in public.job_heartbeats (Milestone 7: proves pg_cron → pg_net → app →
 * DB works; GET /api/health and the admin banner read it). 500 runs
 * (misconfigured, sms_unavailable, failed) don't, so they turn stale and
 * alert after 15 min. A failure to record is logged (ALERT), never fatal.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Domain re-check only starts if the reminder run left enough of maxDuration. */
const DOMAIN_CHECK_START_LIMIT_MS = 30_000;

const NO_STORE = { "Cache-Control": "no-store" };
const json = (body: unknown, status: number) => Response.json(body, { status, headers: NO_STORE });

export async function POST(request: Request): Promise<Response> {
  const env = serverEnv();
  const problem = cronSecretProblem(env.CRON_SECRET, env.NODE_ENV);
  if (problem || !env.CRON_SECRET) {
    console.error(`ALERT: reminder job called but CRON_SECRET is not usable (${problem})`);
    return json({ error: "not_configured" }, 503);
  }
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), env.CRON_SECRET)) {
    return json({ error: "unauthorized" }, 401);
  }

  const started = Date.now();
  const response = await runReminders(started);
  if (response.ok) await heartbeat();
  await recheckDomains(started);
  return response;
}

/** Records the reminder heartbeat; logs, never throws. */
async function heartbeat(): Promise<void> {
  try {
    await recordHeartbeat("reminders", new Date());
  } catch (e) {
    console.error(
      "ALERT: reminder heartbeat not recorded",
      e instanceof Error ? e.message : String(e),
    );
  }
}

/** Re-checks stale custom domains in the time left; logs, never throws. */
async function recheckDomains(started: number): Promise<void> {
  const elapsed = Date.now() - started;
  if (elapsed > DOMAIN_CHECK_START_LIMIT_MS) return;
  try {
    const r = await refreshStaleDomains(new Date(), { limit: 3, budgetMs: 10_000 });
    if (r.checked + r.failed > 0) {
      console.info(`[domains] re-checked=${r.checked} changed=${r.changed} failed=${r.failed}`);
    }
  } catch (e) {
    console.error("[domains] re-check failed", e instanceof Error ? e.message : String(e));
  }
}

async function runReminders(started: number): Promise<Response> {
  try {
    const r = await runReminderJob(new Date());
    console.info(
      `[reminders] claimed=${r.claimed} sent=${r.sent} failed=${r.failed} skippedCap=${r.skippedCap} skippedPast=${r.skippedPast} released=${r.released} ms=${Date.now() - started}`,
    );
    return json(r, 200);
  } catch (err) {
    if (err instanceof ReminderMisconfiguredError) {
      console.error(`ALERT: reminder job refused to run (nothing claimed): ${err.message}`);
      return json({ error: "misconfigured" }, 500);
    }
    if (err instanceof ReminderSmsUnavailableError) {
      console.error("ALERT: reminder job skipped, no SMS provider configured (nothing claimed)");
      return json({ error: "sms_unavailable" }, 500);
    }
    console.error(
      "ALERT: reminder job failed",
      maskPhonesIn(err instanceof Error ? err.message : String(err)),
    );
    return json({ error: "failed" }, 500);
  }
}

export function GET(): Response {
  return new Response(null, { status: 405, headers: { Allow: "POST", ...NO_STORE } });
}
