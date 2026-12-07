import "server-only";
import { isHeartbeatStale } from "@/core/health/heartbeat";
import { HEARTBEAT_STALE_MINUTES, type JobHealth } from "@/lib/pilot-contract";
import { adminDb } from "./db/admin";

/*
 * Scheduled-job heartbeat (Milestone 7, table public.job_heartbeats, service
 * role only). POST /api/cron/reminders records a run; the admin layout and
 * GET /api/health read it. Staleness rule: src/core/health/heartbeat.ts.
 */

export type HeartbeatJob = JobHealth["job"];

/** Upserts (job, last_ok_at = now). Throws on DB errors; callers log them. */
export async function recordHeartbeat(job: HeartbeatJob, now: Date): Promise<void> {
  const { error } = await adminDb()
    .from("job_heartbeats")
    .upsert({ job, last_ok_at: now.toISOString() }, { onConflict: "job" });
  if (error) throw error;
}

/**
 * Health of the reminder job: stale when it never ran or its last successful
 * run is older than HEARTBEAT_STALE_MINUTES (15; the job runs every 5).
 * Throws on DB errors (GET /api/health → 503; the admin layout should treat a
 * throw as "unknown" and not break the page).
 */
export async function getJobHealth(now: Date): Promise<JobHealth> {
  const { data, error } = await adminDb()
    .from("job_heartbeats")
    .select("last_ok_at")
    .eq("job", "reminders")
    .maybeSingle<{ last_ok_at: string }>();
  if (error) throw error;
  const lastOkAt = data?.last_ok_at ?? null;
  return {
    job: "reminders",
    lastOkAt: lastOkAt ? new Date(lastOkAt).toISOString() : null,
    stale: isHeartbeatStale(lastOkAt, now, HEARTBEAT_STALE_MINUTES),
  };
}
