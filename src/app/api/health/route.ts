import { getJobHealth } from "@/server/heartbeat";

/**
 * GET /api/health — for a free external uptime monitor (Milestone 7).
 * Any host, no auth (the proxy matcher skips /api/), never cached.
 *   200 {"ok":true}   the reminder job ran within HEARTBEAT_STALE_MINUTES
 *   503 {"ok":false}  stale, never ran, or the DB query failed
 * The body reveals nothing else (no timestamps, no error text).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(): Promise<Response> {
  let ok = false;
  try {
    ok = !(await getJobHealth(new Date())).stale;
  } catch (e) {
    console.error("[health] heartbeat read failed", e instanceof Error ? e.message : String(e));
  }
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: NO_STORE });
}
