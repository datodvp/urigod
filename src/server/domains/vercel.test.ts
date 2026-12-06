import { describe, expect, it } from "vitest";
import { DomainProviderError } from "./types";
import { VercelDomainProvider } from "./vercel";

interface Call {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  auth: string | null;
}

type Route = (call: Call) => { status: number; body?: unknown } | Promise<never>;

function fakeFetch(routes: Record<string, Route | { status: number; body?: unknown }>) {
  const calls: Call[] = [];
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const call: Call = {
      method: init?.method ?? "GET",
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      auth: new Headers(init?.headers).get("authorization"),
    };
    calls.push(call);
    const key = `${call.method} ${call.path}`;
    const route = routes[key];
    if (!route)
      return new Response(JSON.stringify({ error: { code: "not_found" } }), { status: 404 });
    const res = typeof route === "function" ? await route(call) : route;
    return new Response(res.body === undefined ? null : JSON.stringify(res.body), {
      status: res.status,
    });
  };
  return { calls, fetchImpl: fetchImpl as typeof fetch };
}

const P = "prj_123";
const projectDomain = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  apexName: "madmen.ge",
  projectId: P,
  verified: true,
  ...over,
});
const config = (misconfigured: boolean) => ({
  misconfigured,
  configuredBy: misconfigured ? null : "A",
  recommendedIPv4: [{ rank: 1, value: ["76.76.21.21"] }],
  recommendedCNAME: [{ rank: 1, value: "cname.vercel-dns.com." }],
});

function provider(routes: Parameters<typeof fakeFetch>[0], teamId?: string) {
  const f = fakeFetch(routes);
  const p = new VercelDomainProvider({
    token: "tok_secret",
    projectId: P,
    teamId,
    fetch: f.fetchImpl,
    timeoutMs: 50,
  });
  return { p, calls: f.calls };
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "resolved";
  } catch (e) {
    return e instanceof DomainProviderError ? e.code : `other: ${String(e)}`;
  }
}

describe("VercelDomainProvider.add", () => {
  it("adds the apex and a www alias that 308-redirects to it, then reports DNS records", async () => {
    const { p, calls } = provider(
      {
        [`POST /v10/projects/${P}/domains`]: (c) => ({
          status: 200,
          body: projectDomain((c.body as { name: string }).name),
        }),
        [`GET /v9/projects/${P}/domains/madmen.ge`]: {
          status: 200,
          body: projectDomain("madmen.ge"),
        },
        "GET /v6/domains/madmen.ge/config": { status: 200, body: config(true) },
      },
      "team_9",
    );
    const state = await p.add("madmen.ge");

    expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([
      { name: "madmen.ge" },
      { name: "www.madmen.ge", redirect: "madmen.ge", redirectStatusCode: 308 },
    ]);
    expect(calls.every((c) => c.auth === "Bearer tok_secret")).toBe(true);
    expect(calls.every((c) => c.query.teamId === "team_9")).toBe(true);
    expect(state).toEqual({
      verified: true,
      misconfigured: true,
      records: [
        { type: "A", name: "@", value: "76.76.21.21" },
        { type: "CNAME", name: "www", value: "cname.vercel-dns.com" },
      ],
      message: expect.stringMatching(/DNS/),
    });
  });

  it("adds no www alias for a subdomain and asks for one CNAME", async () => {
    const { p, calls } = provider({
      [`POST /v10/projects/${P}/domains`]: { status: 200, body: projectDomain("book.madmen.ge") },
      [`GET /v9/projects/${P}/domains/book.madmen.ge`]: {
        status: 200,
        body: projectDomain("book.madmen.ge"),
      },
      "GET /v6/domains/book.madmen.ge/config": { status: 200, body: config(true) },
    });
    const state = await p.add("book.madmen.ge");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(calls.some((c) => "teamId" in c.query)).toBe(false);
    expect(state.records).toEqual([{ type: "CNAME", name: "book", value: "cname.vercel-dns.com" }]);
  });

  it("is idempotent when the domain is already on this project (409 + GET 200)", async () => {
    const { p } = provider({
      [`POST /v10/projects/${P}/domains`]: {
        status: 409,
        body: { error: { code: "domain_already_in_use", message: "in use" } },
      },
      [`GET /v9/projects/${P}/domains/madmen.ge`]: {
        status: 200,
        body: projectDomain("madmen.ge"),
      },
      [`GET /v9/projects/${P}/domains/www.madmen.ge`]: {
        status: 200,
        body: projectDomain("www.madmen.ge"),
      },
      "GET /v6/domains/madmen.ge/config": { status: 200, body: config(false) },
    });
    expect(await p.add("madmen.ge")).toEqual({
      verified: true,
      misconfigured: false,
      records: [],
      message: null,
    });
  });

  it("maps a domain used by another project to domain_taken", async () => {
    const { p } = provider({
      [`POST /v10/projects/${P}/domains`]: {
        status: 409,
        body: { error: { code: "domain_already_in_use", message: "used by another project" } },
      },
    });
    expect(await codeOf(p.add("madmen.ge"))).toBe("domain_taken");
  });

  it("rolls back the apex when the www alias is taken", async () => {
    const { p, calls } = provider({
      [`POST /v10/projects/${P}/domains`]: (c) =>
        (c.body as { name: string }).name === "madmen.ge"
          ? { status: 200, body: projectDomain("madmen.ge") }
          : { status: 409, body: { error: { code: "domain_already_in_use" } } },
      [`DELETE /v9/projects/${P}/domains/madmen.ge`]: { status: 200, body: {} },
    });
    expect(await codeOf(p.add("madmen.ge"))).toBe("domain_taken");
    expect(calls.at(-1)).toMatchObject({
      method: "DELETE",
      path: `/v9/projects/${P}/domains/madmen.ge`,
    });
  });

  it("maps auth/config errors to provider_unavailable and the rest to provider_error", async () => {
    for (const status of [401, 403]) {
      const { p } = provider({ [`POST /v10/projects/${P}/domains`]: { status, body: {} } });
      expect(await codeOf(p.add("madmen.ge"))).toBe("provider_unavailable");
    }
    const notFoundProject = provider({
      [`POST /v10/projects/${P}/domains`]: { status: 404, body: { error: { code: "not_found" } } },
    });
    expect(await codeOf(notFoundProject.p.add("madmen.ge"))).toBe("provider_unavailable");
    for (const status of [429, 500, 502]) {
      const { p } = provider({ [`POST /v10/projects/${P}/domains`]: { status, body: {} } });
      expect(await codeOf(p.add("madmen.ge"))).toBe("provider_error");
    }
    const invalid = provider({
      [`POST /v10/projects/${P}/domains`]: {
        status: 400,
        body: { error: { code: "invalid_domain", message: "bad" } },
      },
    });
    expect(await codeOf(invalid.p.add("madmen.ge"))).toBe("invalid_domain");
  });

  it("maps network errors and timeouts to provider_error and never leaks the token", async () => {
    const down = new VercelDomainProvider({
      token: "tok_secret",
      projectId: P,
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
    });
    expect(await codeOf(down.add("madmen.ge"))).toBe("provider_error");

    const hang = new VercelDomainProvider({
      token: "tok_secret",
      projectId: P,
      timeoutMs: 20,
      fetch: ((_: unknown, init?: RequestInit) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        })) as typeof fetch,
    });
    try {
      await hang.add("madmen.ge");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DomainProviderError);
      expect((e as DomainProviderError).code).toBe("provider_error");
      expect(String((e as Error).message)).not.toContain("tok_secret");
    }
  });
});

describe("VercelDomainProvider.get", () => {
  it("asks Vercel to verify an unverified domain and returns its TXT challenge", async () => {
    const unverified = projectDomain("madmen.ge", {
      verified: false,
      verification: [
        {
          type: "TXT",
          domain: "_vercel.madmen.ge",
          value: "vc-domain-verify=madmen.ge,abc",
          reason: "pending_domain_verification",
        },
      ],
    });
    const { p, calls } = provider({
      [`GET /v9/projects/${P}/domains/madmen.ge`]: { status: 200, body: unverified },
      [`POST /v9/projects/${P}/domains/madmen.ge/verify`]: {
        status: 400,
        body: { error: { code: "missing_txt_record" } },
      },
      "GET /v6/domains/madmen.ge/config": { status: 200, body: config(true) },
    });
    const state = await p.get("madmen.ge");
    expect(calls.map((c) => `${c.method} ${c.path}`)).toContain(
      `POST /v9/projects/${P}/domains/madmen.ge/verify`,
    );
    expect(state.verified).toBe(false);
    expect(state.records).toContainEqual({
      type: "TXT",
      name: "_vercel",
      value: "vc-domain-verify=madmen.ge,abc",
    });
    expect(state.message).toMatch(/TXT/);
  });

  it("uses the verify response when verification succeeds", async () => {
    const { p } = provider({
      [`GET /v9/projects/${P}/domains/madmen.ge`]: {
        status: 200,
        body: projectDomain("madmen.ge", { verified: false, verification: [] }),
      },
      [`POST /v9/projects/${P}/domains/madmen.ge/verify`]: {
        status: 200,
        body: projectDomain("madmen.ge", { verified: true }),
      },
      "GET /v6/domains/madmen.ge/config": { status: 200, body: config(false) },
    });
    expect(await p.get("madmen.ge")).toEqual({
      verified: true,
      misconfigured: false,
      records: [],
      message: null,
    });
  });

  it("reports a domain that disappeared from the project as not verified", async () => {
    const { p } = provider({
      "GET /v6/domains/madmen.ge/config": { status: 200, body: config(true) },
    });
    const state = await p.get("madmen.ge");
    expect(state.verified).toBe(false);
    expect(state.message).toMatch(/not on the hosting project/i);
  });
});

describe("VercelDomainProvider.remove", () => {
  it("deletes the www alias then the domain, ignoring 404s", async () => {
    const { p, calls } = provider({
      [`DELETE /v9/projects/${P}/domains/madmen.ge`]: { status: 200, body: {} },
    });
    await p.remove("madmen.ge");
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `DELETE /v9/projects/${P}/domains/www.madmen.ge`,
      `DELETE /v9/projects/${P}/domains/madmen.ge`,
    ]);
  });

  it("fails on other errors", async () => {
    const { p } = provider({
      [`DELETE /v9/projects/${P}/domains/www.madmen.ge`]: { status: 500, body: {} },
    });
    expect(await codeOf(p.remove("madmen.ge"))).toBe("provider_error");
  });
});
