import { beforeEach, describe, expect, it, vi } from "vitest";

/** Minimal fake of the supabase query builder: records filters and inserts. */
const db = vi.hoisted(() => ({
  calls: [] as { table: string; op: string; args: unknown[] }[],
  sessionRow: null as unknown,
}));

vi.mock("./db/admin", () => ({
  adminDb: () => ({
    from(table: string) {
      const record = (op: string, ...args: unknown[]) => db.calls.push({ table, op, args });
      const builder = {
        select: (...a: unknown[]) => (record("select", ...a), builder),
        eq: (...a: unknown[]) => (record("eq", ...a), builder),
        gt: (...a: unknown[]) => (record("gt", ...a), builder),
        update: (...a: unknown[]) => (record("update", ...a), builder),
        upsert: (...a: unknown[]) => (record("upsert", ...a), builder),
        insert: async (...a: unknown[]) => (record("insert", ...a), { error: null }),
        single: async () => ({
          data: { id: "cust-1", name: "Nino", phone: "+995555123456" },
          error: null,
        }),
        maybeSingle: async () => ({ data: db.sessionRow, error: null }),
        then: (resolve: (v: unknown) => void) => resolve({ error: null }),
      };
      return builder;
    },
  }),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {} }) }));

const { cleanName, createCustomerSession, findCustomerByToken } =
  await import("./customer-session");

const SHOP = "11111111-1111-4111-8111-111111111111";
const TOKEN = "a".repeat(43);
const NOW = new Date("2026-12-06T10:00:00Z");

beforeEach(() => {
  db.calls = [];
  db.sessionRow = null;
});

describe("cleanName", () => {
  it("trims and turns blanks into null", () => {
    expect(cleanName("  Nino  ")).toBe("Nino");
    expect(cleanName("   ")).toBeNull();
    expect(cleanName("")).toBeNull();
    expect(cleanName(null)).toBeNull();
    expect(cleanName(undefined)).toBeNull();
  });
});

describe("createCustomerSession", () => {
  it("stores the shop the session was opened on", async () => {
    const { token, expiresAt } = await createCustomerSession("+995555123456", null, SHOP, NOW);
    const insert = db.calls.find((c) => c.table === "customer_sessions" && c.op === "insert");
    expect(insert?.args[0]).toMatchObject({ customer_id: "cust-1", shop_id: SHOP });
    expect((insert?.args[0] as { token_hash: string }).token_hash).not.toContain(token);
    expect(expiresAt.toISOString()).toBe("2027-06-04T10:00:00.000Z");
  });
});

describe("findCustomerByToken", () => {
  it("only looks the token up within the given shop", async () => {
    db.sessionRow = {
      id: "s-1",
      last_used_at: NOW.toISOString(),
      customers: { id: "cust-1", name: "Nino", phone: "+995555123456" },
    };
    expect(await findCustomerByToken(TOKEN, SHOP, NOW)).toEqual({
      id: "cust-1",
      name: "Nino",
      phone: "+995555123456",
    });
    const filters = db.calls.filter((c) => c.op === "eq").map((c) => c.args);
    expect(filters).toContainEqual(["shop_id", SHOP]);
  });

  it("returns null when the session belongs to another shop (no row)", async () => {
    expect(await findCustomerByToken(TOKEN, SHOP, NOW)).toBeNull();
  });

  it("does not query for malformed tokens", async () => {
    expect(await findCustomerByToken("short", SHOP, NOW)).toBeNull();
    expect(db.calls).toEqual([]);
  });
});
