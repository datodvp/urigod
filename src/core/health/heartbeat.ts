/**
 * Scheduled-job heartbeat staleness (pure). A job is stale when it never
 * recorded a successful run, when the stored value can't be read, or when the
 * last run is more than `staleMinutes` before `now`. A timestamp slightly in
 * the future (clock skew between DB and app) counts as fresh.
 */
export function isHeartbeatStale(
  lastOkAt: string | null,
  now: Date,
  staleMinutes: number,
): boolean {
  if (!lastOkAt) return true;
  const last = Date.parse(normalizePgTimestamp(lastOkAt));
  if (Number.isNaN(last)) return true;
  return now.getTime() - last > staleMinutes * 60_000;
}

/** "2026-12-07 13:50:00+04" (Postgres text) → "2026-12-07T13:50:00+04:00". */
function normalizePgTimestamp(s: string): string {
  return s.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
}
