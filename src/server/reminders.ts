import "server-only";
import { z } from "zod";
import { DEFAULT_TIMEZONE } from "@/core/availability/time";
import { reminderSmsText } from "@/core/reminders/text";
import { maskPhone, maskPhonesIn } from "@/lib/phone";
import { shopSiteUrl } from "./dashboard/site-url";
import { adminDb } from "./db/admin";
import { serverEnv } from "./env";
import { firstBlockedRule, type RateLimitHit } from "./rate-limit";
import { reminderSmsRules } from "./rate-limit-rules";
import { getSmsProvider, type SmsProvider } from "./sms";

/**
 * Reminder job (Milestone 5, docs/features/reminders.md).
 *
 * pg_cron → POST /api/cron/reminders → runReminderJob → public.claim_due_reminders
 * (which stamps reminder_sent_at BEFORE returning the rows, so a reminder is
 * sent at most once) → caps → one GSM-7 SMS per booking. A failed or timed-out
 * send is logged and lost, never retried. Only rows blocked by the platform
 * cap are released (reminder_sent_at reset) so the next tick retries them.
 */

/** Rows per claim_due_reminders call. */
export const REMINDER_BATCH_SIZE = 50;
/** Claims per run (so at most 500 SMS per 5-minute tick). */
export const REMINDER_MAX_BATCHES = 10;
/** Parallel sends within a batch. */
export const REMINDER_SEND_CONCURRENCY = 10;
/** One provider call may take at most this long; then it counts as failed. */
export const REMINDER_SEND_TIMEOUT_MS = 5_000;
/**
 * No new batch is claimed after this much time. Worst case per batch is
 * ceil(50 / 10) × 5 s = 25 s, so a run ends by ~45 s (+ DB calls), inside
 * the route's maxDuration of 60 s.
 */
export const REMINDER_TIME_BUDGET_MS = 20_000;

const GLOBAL_RULE_KEY = "sms:reminder:global:1d";

export interface ReminderJobResult {
  /** Rows returned by claim_due_reminders (marked as sent when claimed). */
  claimed: number;
  sent: number;
  /** Provider error, send timeout, rate-limit DB error or malformed row: lost, not retried. */
  failed: number;
  /** Blocked by the per-shop daily cap: no SMS, row stays claimed (lost), ALERT logged. */
  skippedCap: number;
  /** The booking had already started when the job ran (late tick): no SMS. */
  skippedPast: number;
  /** Blocked by the platform cap: reminder_sent_at reset, retried next tick. */
  released: number;
}

/** No usable SMS provider (production without a real one). Nothing was claimed. */
export class ReminderSmsUnavailableError extends Error {
  constructor(cause: unknown) {
    super("reminder job: SMS provider unavailable", { cause });
    this.name = "ReminderSmsUnavailableError";
  }
}

/** Production config that would produce broken cancel links. Nothing was claimed. */
export class ReminderMisconfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReminderMisconfiguredError";
  }
}

export interface ReminderJobDeps {
  /** public.claim_due_reminders(p_limit): claims and returns due rows. */
  claim(limit: number): Promise<unknown[]>;
  /** Resets reminder_sent_at of claimed-but-unsent bookings so they are retried. */
  release(bookingIds: string[], shopIds: string[]): Promise<void>;
  hit?: RateLimitHit;
  /** Lazily resolves the provider; throws when none is configured. */
  sms(): SmsProvider;
  site: { rootDomain: string; development: boolean; port: number };
  /** Milliseconds since the run started. */
  elapsedMs(): number;
  log: Pick<Console, "info" | "error">;
  sendTimeoutMs?: number;
}

const claimedRow = z.object({
  booking_id: z.guid(),
  shop_id: z.guid(),
  shop_name: z.string(),
  shop_slug: z.string().regex(/^[a-z0-9-]{1,40}$/),
  shop_custom_domain: z
    .string()
    .regex(/^[a-z0-9.-]{1,253}$/)
    .nullable(),
  start_at: z
    .string()
    .refine((s) => !Number.isNaN(Date.parse(s)))
    .transform((s) => new Date(s)),
  service_name: z.string(),
  staff_name: z.string().nullable().optional(),
  customer_phone: z.string().regex(/^\+9955\d{8}$/),
  cancel_token: z.string().regex(/^[0-9a-f]{48}$/),
});
type ClaimedRow = z.infer<typeof claimedRow>;

function defaultDeps(): ReminderJobDeps {
  const env = serverEnv();
  const started = Date.now();
  return {
    claim: async (limit) => {
      const { data, error } = await adminDb().rpc("claim_due_reminders", { p_limit: limit });
      if (error) throw error;
      return Array.isArray(data) ? data : [];
    },
    // Ids come from claim_due_reminders in this run (not from input); the
    // shop filter is defence in depth for the service-role client.
    release: async (bookingIds, shopIds) => {
      const { error } = await adminDb()
        .from("bookings")
        .update({ reminder_sent_at: null })
        .in("id", bookingIds)
        .in("shop_id", shopIds)
        .not("reminder_sent_at", "is", null);
      if (error) throw error;
    },
    sms: getSmsProvider,
    site: {
      rootDomain: env.ROOT_DOMAIN,
      development: env.NODE_ENV !== "production",
      port: env.APP_PORT,
    },
    elapsedMs: () => Date.now() - started,
    log: console,
  };
}

/** Error text safe for logs: no phone numbers, no cancel tokens. */
function safeMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return maskPhonesIn(msg)
    .replace(/[0-9a-f]{48}/gi, "<token>")
    .slice(0, 300);
}

/** Rejects after `ms`. A timed-out send may still be delivered by the provider. */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`SMS send timed out after ${ms} ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Claims due reminders in batches and sends one SMS per booking.
 * Throws (before claiming anything) ReminderMisconfiguredError in production
 * with a localhost/dotless ROOT_DOMAIN, and ReminderSmsUnavailableError when
 * there is no SMS provider. Other errors (DB down) propagate.
 */
export async function runReminderJob(
  now: Date = new Date(),
  deps: ReminderJobDeps = defaultDeps(),
): Promise<ReminderJobResult> {
  const root = deps.site.rootDomain;
  if (!deps.site.development && (root === "localhost" || !root.includes("."))) {
    throw new ReminderMisconfiguredError(
      `ROOT_DOMAIN "${root}" can't build public cancel links in production`,
    );
  }
  // Resolve the provider BEFORE claiming: claiming marks rows as sent, so a
  // misconfigured deployment would otherwise silently burn every reminder.
  let sms: SmsProvider;
  try {
    sms = deps.sms();
  } catch (err) {
    throw new ReminderSmsUnavailableError(err);
  }
  const sendTimeoutMs = deps.sendTimeoutMs ?? REMINDER_SEND_TIMEOUT_MS;

  const result: ReminderJobResult = {
    claimed: 0,
    sent: 0,
    failed: 0,
    skippedCap: 0,
    skippedPast: 0,
    released: 0,
  };
  /** Set once the platform cap blocks: no more sends in this run. */
  let globalBlocked = false;
  /** Claimed rows that must go back to the queue (platform cap). */
  const toRelease: ClaimedRow[] = [];

  const processRow = async (raw: unknown) => {
    const parsed = claimedRow.safeParse(raw);
    if (!parsed.success) {
      result.failed += 1;
      const id = (raw as { booking_id?: unknown } | null)?.booking_id;
      deps.log.error(
        `reminder: malformed claimed row (booking ${typeof id === "string" ? id.slice(0, 36) : "?"}), not sent`,
      );
      return;
    }
    const r: ClaimedRow = parsed.data;

    if (r.start_at.getTime() <= now.getTime()) {
      result.skippedPast += 1;
      return;
    }
    if (globalBlocked) {
      toRelease.push(r);
      return;
    }

    let blocked;
    try {
      blocked = await firstBlockedRule(reminderSmsRules(r.shop_id), deps.hit);
    } catch (err) {
      result.failed += 1;
      deps.log.error(
        `reminder: rate limit check failed for booking ${r.booking_id}`,
        safeMessage(err),
      );
      return;
    }
    if (blocked?.key === GLOBAL_RULE_KEY) {
      toRelease.push(r);
      if (!globalBlocked) {
        globalBlocked = true;
        deps.log.error(
          `ALERT: platform reminder cap ${blocked.key} (${blocked.max}/${blocked.windowSec}s) reached; run stopped, unsent reminders released for the next tick`,
        );
      }
      return;
    }
    if (blocked) {
      result.skippedCap += 1;
      deps.log.error(
        `ALERT: reminder SMS cap ${blocked.key} (${blocked.max}/${blocked.windowSec}s) reached; shop ${r.shop_id}, booking ${r.booking_id} not reminded`,
      );
      return;
    }

    const siteUrl = shopSiteUrl(
      // claim_due_reminders returns shop_custom_domain only when its status is
      // "verified" (20261209000001_admin.sql), so a non-null value is verified.
      {
        slug: r.shop_slug,
        customDomain: r.shop_custom_domain,
        domainStatus: r.shop_custom_domain ? "verified" : null,
      },
      deps.site,
    );
    const text = reminderSmsText(
      {
        shopName: r.shop_name,
        startAt: r.start_at,
        serviceName: r.service_name,
        cancelUrl: `${siteUrl}/c/${r.cancel_token}`,
      },
      DEFAULT_TIMEZONE,
    );
    try {
      await withTimeout(sms.send(r.customer_phone, text), sendTimeoutMs);
      result.sent += 1;
    } catch (err) {
      result.failed += 1;
      deps.log.error(
        `reminder SMS failed: booking ${r.booking_id}, to ${maskPhone(r.customer_phone)}`,
        safeMessage(err),
      );
    }
  };

  for (let batch = 0; batch < REMINDER_MAX_BATCHES && !globalBlocked; batch++) {
    if (deps.elapsedMs() > REMINDER_TIME_BUDGET_MS) break;
    const rows = await deps.claim(REMINDER_BATCH_SIZE);
    result.claimed += rows.length;

    let next = 0;
    const worker = async () => {
      while (next < rows.length) await processRow(rows[next++]);
    };
    await Promise.all(
      Array.from({ length: Math.min(REMINDER_SEND_CONCURRENCY, rows.length) }, worker),
    );

    if (rows.length < REMINDER_BATCH_SIZE) break;
  }

  if (toRelease.length > 0) {
    const ids = toRelease.map((r) => r.booking_id);
    const shopIds = [...new Set(toRelease.map((r) => r.shop_id))];
    try {
      await deps.release(ids, shopIds);
      result.released = ids.length;
    } catch (err) {
      deps.log.error(
        `ALERT: reminder release failed; ${ids.length} reminders stay claimed and are lost`,
        safeMessage(err),
      );
    }
  }
  return result;
}
