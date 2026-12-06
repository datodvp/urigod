import "server-only";
import type { DomainStatus } from "@/lib/admin-contract";
import { adminDb } from "../db/admin";
import { getDomainProvider } from "./index";
import { nextDomainStatus } from "./status";
import { DomainProviderError, type DomainProvider, type ProviderDomainState } from "./types";

/**
 * Background re-check of custom domains (M6 review, finding 3). Run at the end
 * of every reminder cron tick (POST /api/cron/reminders, every 5 minutes):
 * up to `limit` domains whose status is verified or misconfigured and whose
 * custom_domain_checked_at is older than STALE_DOMAIN_AGE_MS are asked again
 * (provider.get) and their status / message / checked_at stored, oldest
 * first. A verified domain that broke becomes "misconfigured" (logged as
 * ALERT), so links fall back to the slug URL. Pending domains are not
 * re-checked here (the admin finishes their setup with "check again").
 *
 * Second line of defence in SQL: claim_due_reminders uses a custom domain only
 * when it is verified AND was checked within 3 days
 * (20261209000002_admin_hardening.sql), so if this job stops running, SMS
 * links fall back to the slug URL after 3 days.
 *
 * Never throws. A provider error leaves the row untouched (retried next tick).
 */

/** A domain counts as stale this long after its last check. */
export const STALE_DOMAIN_AGE_MS = 24 * 60 * 60 * 1000;
/** Per-domain cap on the provider call (Vercel makes 2–3 requests). */
export const STALE_DOMAIN_TIMEOUT_MS = 10_000;

export interface StaleDomainRow {
  id: string;
  custom_domain: string;
  custom_domain_status: DomainStatus;
}

export interface RefreshStaleDeps {
  /** Rows with status verified/misconfigured and checked_at < cutoff (or null), oldest first. */
  loadStale(cutoffIso: string, limit: number): Promise<StaleDomainRow[]>;
  /** Throws DomainProviderError("provider_unavailable") when not configured. */
  provider(): DomainProvider;
  /** Stores the result, guarded by id AND custom_domain (unchanged since loading). */
  save(
    row: StaleDomainRow,
    update: { status: DomainStatus; message: string | null; checkedAt: string },
  ): Promise<void>;
  /** Milliseconds since the caller started (the cron run). */
  elapsedMs(): number;
  log: Pick<Console, "info" | "error">;
}

export interface RefreshStaleResult {
  checked: number;
  /** Rows whose status changed. */
  changed: number;
  failed: number;
}

function defaultDeps(): RefreshStaleDeps {
  const started = Date.now();
  return {
    loadStale: async (cutoffIso, limit) => {
      const { data, error } = await adminDb()
        .from("shops")
        .select("id, custom_domain, custom_domain_status")
        .not("custom_domain", "is", null)
        .in("custom_domain_status", ["verified", "misconfigured"])
        .or(`custom_domain_checked_at.is.null,custom_domain_checked_at.lt.${cutoffIso}`)
        .order("custom_domain_checked_at", { ascending: true, nullsFirst: true })
        .limit(limit);
      if (error) throw error;
      return (data ?? []) as StaleDomainRow[];
    },
    provider: getDomainProvider,
    // Ids come from loadStale in this run, not from input.
    save: async (row, u) => {
      const { error } = await adminDb()
        .from("shops")
        .update({
          custom_domain_status: u.status,
          custom_domain_message: u.message,
          custom_domain_checked_at: u.checkedAt,
        })
        .eq("id", row.id)
        .eq("custom_domain", row.custom_domain);
      if (error) throw error;
    },
    elapsedMs: () => Date.now() - started,
    log: console,
  };
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`domain check timed out after ${ms} ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function refreshStaleDomains(
  now: Date = new Date(),
  opts: { limit?: number; budgetMs?: number; perDomainTimeoutMs?: number } = {},
  deps: RefreshStaleDeps = defaultDeps(),
): Promise<RefreshStaleResult> {
  const result: RefreshStaleResult = { checked: 0, changed: 0, failed: 0 };
  const limit = opts.limit ?? 3;
  const budgetMs = opts.budgetMs ?? 15_000;
  const timeoutMs = opts.perDomainTimeoutMs ?? STALE_DOMAIN_TIMEOUT_MS;

  let provider: DomainProvider;
  try {
    provider = deps.provider();
  } catch (e) {
    if (!(e instanceof DomainProviderError))
      deps.log.error("[domains] provider failed", errText(e));
    return result; // no provider configured: nothing to check
  }

  let rows: StaleDomainRow[];
  try {
    rows = await deps.loadStale(new Date(now.getTime() - STALE_DOMAIN_AGE_MS).toISOString(), limit);
  } catch (e) {
    deps.log.error("[domains] loading stale domains failed", errText(e));
    return result;
  }

  for (const row of rows) {
    if (deps.elapsedMs() > budgetMs) break;
    let state: ProviderDomainState;
    try {
      state = await withTimeout(provider.get(row.custom_domain), timeoutMs);
    } catch (e) {
      result.failed += 1;
      deps.log.error(
        `[domains] re-check of ${row.custom_domain} (shop ${row.id}) failed`,
        errText(e),
      );
      continue;
    }
    const status = nextDomainStatus(row.custom_domain_status, state);
    try {
      await deps.save(row, {
        status,
        message: state.message ? state.message.slice(0, 300) : null,
        checkedAt: now.toISOString(),
      });
    } catch (e) {
      result.failed += 1;
      deps.log.error(`[domains] saving ${row.custom_domain} failed`, errText(e));
      continue;
    }
    result.checked += 1;
    if (status !== row.custom_domain_status) {
      result.changed += 1;
      if (status === "misconfigured") {
        deps.log.error(
          `ALERT: custom domain ${row.custom_domain} (shop ${row.id}) is misconfigured; links use the slug URL until it is fixed`,
        );
      } else {
        deps.log.info(
          `[domains] custom domain ${row.custom_domain} (shop ${row.id}) is ${status} again`,
        );
      }
    }
  }
  return result;
}
