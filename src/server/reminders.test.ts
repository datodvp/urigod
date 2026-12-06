import { afterEach, describe, expect, it, vi } from "vitest";
import {
  REMINDER_BATCH_SIZE,
  REMINDER_MAX_BATCHES,
  REMINDER_SEND_CONCURRENCY,
  REMINDER_SEND_TIMEOUT_MS,
  REMINDER_TIME_BUDGET_MS,
  ReminderMisconfiguredError,
  ReminderSmsUnavailableError,
  runReminderJob,
  type ReminderJobDeps,
} from "./reminders";
import type { RateLimitRule } from "./rate-limit-rules";

const SHOP_A = "11111111-1111-4111-8111-111111111111";
const SHOP_B = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-08T09:00:00Z");

let seq = 0;
function row(over: Record<string, unknown> = {}) {
  seq += 1;
  const n = String(seq).padStart(12, "0");
  return {
    booking_id: `aaaaaaaa-aaaa-4aaa-8aaa-${n}`,
    shop_id: SHOP_A,
    shop_name: "Demo Barbershop",
    shop_slug: "demo",
    shop_custom_domain: null,
    start_at: "2026-12-08T11:30:00+00:00",
    service_name: "თმის შეჭრა",
    staff_name: "გიორგი",
    customer_phone: "+995555123456",
    cancel_token: n.padStart(48, "0").replace(/0/g, "c"),
    ...over,
  };
}

interface Harness {
  deps: ReminderJobDeps;
  sent: { to: string; text: string }[];
  claims: number[];
  hits: string[];
  errors: string[];
  releases: { ids: string[]; shopIds: string[] }[];
}

function harness(
  batches: unknown[][],
  opts: {
    blocked?: (rule: RateLimitRule) => boolean;
    sendFails?: (to: string) => boolean;
    smsUnavailable?: boolean;
    development?: boolean;
    elapsed?: () => number;
    sendHangs?: (to: string) => boolean;
    rootDomain?: string;
  } = {},
): Harness {
  const h: Harness = { sent: [], claims: [], hits: [], errors: [], releases: [], deps: undefined! };
  const queue = [...batches];
  h.deps = {
    claim: async (limit) => {
      h.claims.push(limit);
      return queue.shift() ?? [];
    },
    hit: async (rule) => {
      h.hits.push(rule.key);
      return !(opts.blocked?.(rule) ?? false);
    },
    sms: () => {
      if (opts.smsUnavailable) throw new Error("no real SMS provider configured");
      return {
        send: async (to, text) => {
          if (opts.sendHangs?.(to)) return new Promise<void>(() => {});
          if (opts.sendFails?.(to)) throw new Error(`provider rejected ${to}: ${text}`);
          h.sent.push({ to, text });
        },
      };
    },
    release: async (ids, shopIds) => {
      h.releases.push({ ids, shopIds });
    },
    site: {
      rootDomain: opts.rootDomain ?? "urigod.ge",
      development: opts.development ?? false,
      port: 3000,
    },
    sendTimeoutMs: 20,
    elapsedMs: opts.elapsed ?? (() => 0),
    log: {
      info: () => {},
      error: (...args: unknown[]) => h.errors.push(args.map(String).join(" ")),
    },
  };
  return h;
}

afterEach(() => vi.restoreAllMocks());

describe("runReminderJob", () => {
  it("sends one Latin GSM-7 SMS per claimed booking with the shop's cancel link", async () => {
    const a = row();
    const b = row({
      shop_id: SHOP_B,
      shop_name: "მადმენი",
      shop_slug: "madmen",
      shop_custom_domain: "madmen.ge",
      customer_phone: "+995599000111",
    });
    const h = harness([[a, b]]);
    const result = await runReminderJob(NOW, h.deps);

    expect(result).toEqual({
      claimed: 2,
      sent: 2,
      failed: 0,
      skippedCap: 0,
      skippedPast: 0,
      released: 0,
    });
    expect(h.sent).toEqual([
      {
        to: "+995555123456",
        text: `Demo Barbershop: shekhseneba - 8 dek 15:30, tmis shechra. Gaukmeba: https://demo.urigod.ge/c/${a.cancel_token}`,
      },
      {
        to: "+995599000111",
        text: `madmeni: shekhseneba - 8 dek 15:30, tmis shechra. Gaukmeba: https://madmen.ge/c/${b.cancel_token}`,
      },
    ]);
    // Fewer rows than the batch size means the queue is empty: no second claim.
    expect(h.claims).toEqual([REMINDER_BATCH_SIZE]);
  });

  it("uses http://{slug}.{root}:{APP_PORT} in development", async () => {
    const a = row();
    const h = harness([[a]], { development: true });
    h.deps.site = { rootDomain: "localhost", development: true, port: 3000 };
    await runReminderJob(NOW, h.deps);
    expect(h.sent[0].text).toContain(`http://demo.localhost:3000/c/${a.cancel_token}`);
  });

  it("does not claim anything when no SMS provider is available (nothing is burned)", async () => {
    const h = harness([[row()]], { smsUnavailable: true });
    await expect(runReminderJob(NOW, h.deps)).rejects.toBeInstanceOf(ReminderSmsUnavailableError);
    expect(h.claims).toEqual([]);
  });

  it("keeps claiming full batches, but at most REMINDER_MAX_BATCHES per run", async () => {
    const full = () => Array.from({ length: REMINDER_BATCH_SIZE }, () => row());
    const h = harness(Array.from({ length: REMINDER_MAX_BATCHES + 2 }, full));
    const result = await runReminderJob(NOW, h.deps);
    expect(h.claims).toHaveLength(REMINDER_MAX_BATCHES);
    expect(result.claimed).toBe(REMINDER_BATCH_SIZE * REMINDER_MAX_BATCHES);
    expect(result.sent).toBe(result.claimed);
  });

  it("stops claiming new batches when the time budget is used up", async () => {
    const full = () => Array.from({ length: REMINDER_BATCH_SIZE }, () => row());
    let t = 0;
    const h = harness([full(), full(), full()], { elapsed: () => (t += 20_000) });
    const result = await runReminderJob(NOW, h.deps);
    expect(h.claims.length).toBeLessThan(3);
    expect(result.sent).toBe(result.claimed);
  });

  it("on the platform cap: stops the run, releases unsent rows for the next tick, alerts once", async () => {
    const first = row();
    const rest = [row(), row({ shop_id: SHOP_B }), row()];
    let allowed = 1;
    const h = harness([[first, ...rest], [row()]], {
      blocked: (rule) => rule.key === "sms:reminder:global:1d" && allowed-- <= 0,
    });
    const result = await runReminderJob(NOW, h.deps);
    expect(result).toMatchObject({ claimed: 4, sent: 1, skippedCap: 0, failed: 0, released: 3 });
    expect(h.sent).toHaveLength(1);
    expect(h.claims).toHaveLength(1); // no further batch after the global block
    expect(h.releases).toHaveLength(1);
    expect(new Set(h.releases[0].ids)).toEqual(new Set(rest.map((r) => r.booking_id)));
    expect(new Set(h.releases[0].shopIds)).toEqual(new Set([SHOP_A, SHOP_B]));
    expect(h.errors.filter((e) => e.startsWith("ALERT:"))).toHaveLength(1);
    expect(h.errors[0]).toContain("sms:reminder:global:1d");
  });

  it("logs an ALERT when releasing rows fails (they stay claimed)", async () => {
    const h = harness([[row(), row()]], { blocked: (rule) => rule.key.includes(":global:") });
    h.deps.release = async () => {
      throw new Error("db down");
    };
    const result = await runReminderJob(NOW, h.deps);
    expect(result).toMatchObject({ claimed: 2, sent: 0, released: 0 });
    expect(h.errors.some((e) => e.startsWith("ALERT:") && e.includes("release"))).toBe(true);
  });

  it("skips only the shop over its daily cap and names it in the alert", async () => {
    const h = harness([[row(), row({ shop_id: SHOP_B, shop_slug: "b" })]], {
      blocked: (rule) => rule.key === `sms:reminder:shop:${SHOP_A}:1d`,
    });
    const result = await runReminderJob(NOW, h.deps);
    expect(result).toMatchObject({ claimed: 2, sent: 1, skippedCap: 1 });
    expect(h.sent[0].text).toContain("https://b.urigod.ge/c/");
    expect(h.errors.some((e) => e.startsWith("ALERT:") && e.includes(SHOP_A))).toBe(true);
  });

  it("counts a provider error as failed, never retries, and never logs the token or full phone", async () => {
    const bad = row({ customer_phone: "+995577998877" });
    const good = row();
    const h = harness([[bad, good]], { sendFails: (to) => to === "+995577998877" });
    const result = await runReminderJob(NOW, h.deps);
    expect(result).toMatchObject({ claimed: 2, sent: 1, failed: 1 });
    expect(h.claims).toEqual([REMINDER_BATCH_SIZE]);
    const log = h.errors.join("\n");
    expect(log).toContain(bad.booking_id);
    expect(log).toContain("+995 577 •• •• 77");
    expect(log).not.toContain("577998877");
    expect(log).not.toContain(bad.cancel_token);
  });

  it("counts malformed rows as failed and continues", async () => {
    const good = row();
    const h = harness([[{ booking_id: "x", cancel_token: "y" }, row({ start_at: "nope" }), good]]);
    const result = await runReminderJob(NOW, h.deps);
    expect(result).toMatchObject({ claimed: 3, sent: 1, failed: 2 });
  });

  it("does not remind about a booking that has already started", async () => {
    const h = harness([[row({ start_at: "2026-12-08T08:59:00+00:00" }), row()]]);
    const result = await runReminderJob(NOW, h.deps);
    expect(result).toMatchObject({ claimed: 2, sent: 1, skippedPast: 1 });
  });

  it("times out a hanging send (counted as failed, not retried) and goes on", async () => {
    const h = harness([[row({ customer_phone: "+995511000000" }), row()]], {
      sendHangs: (to) => to === "+995511000000",
    });
    const result = await runReminderJob(NOW, h.deps);
    expect(result).toMatchObject({ claimed: 2, sent: 1, failed: 1 });
    expect(h.errors.some((e) => e.includes("timed out"))).toBe(true);
  });

  it("refuses to run in production with a localhost or dotless ROOT_DOMAIN (nothing claimed)", async () => {
    for (const rootDomain of ["localhost", "urigod", ""]) {
      const h = harness([[row()]], { rootDomain });
      await expect(runReminderJob(NOW, h.deps)).rejects.toBeInstanceOf(ReminderMisconfiguredError);
      expect(h.claims).toEqual([]);
    }
    const dev = harness([[row()]], { rootDomain: "localhost", development: true });
    await expect(runReminderJob(NOW, dev.deps)).resolves.toMatchObject({ sent: 1 });
  });

  it("keeps the worst-case run inside maxDuration 60 s", () => {
    // Last claim starts before the budget; one batch is at most
    // ceil(batch / concurrency) rounds of one send timeout each.
    expect(
      REMINDER_TIME_BUDGET_MS +
        Math.ceil(REMINDER_BATCH_SIZE / REMINDER_SEND_CONCURRENCY) * REMINDER_SEND_TIMEOUT_MS,
    ).toBeLessThanOrEqual(50_000);
  });

  it("returns zeros when nothing is due", async () => {
    const h = harness([]);
    expect(await runReminderJob(NOW, h.deps)).toEqual({
      claimed: 0,
      sent: 0,
      failed: 0,
      skippedCap: 0,
      skippedPast: 0,
      released: 0,
    });
  });
});
