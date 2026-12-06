import { maskPhonesIn } from "@/lib/phone";
import { serverEnv } from "@/server/env";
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
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
