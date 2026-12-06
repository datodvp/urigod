/**
 * Shop slug rules (pure, client and server). Mirrors the DB:
 *   - CHECK on shops.slug: ^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$ (1–40, no leading/trailing dash);
 *   - public.is_reserved_slug(text) + CHECK (migrations 20261209000001_admin.sql,
 *     extended in 20261209000002_admin_hardening.sql).
 * Keep RESERVED_SLUGS identical to the SQL list: a slug is a subdomain of
 * ROOT_DOMAIN, so names the platform uses itself (app., admin., www.) or may
 * use later must never become a shop.
 */

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

export const RESERVED_SLUGS: readonly string[] = [
  "app",
  "admin",
  "www",
  "api",
  "mail",
  "smtp",
  "static",
  "assets",
  "cdn",
  "status",
  "help",
  "support",
  "docs",
  "blog",
  "dashboard",
  "login",
  "auth",
  "root",
  "test",
  "dev",
  "staging",
  "ns",
  "ns1",
  "ns2",
  "mx",
  "ftp",
  "m",
  "email",
  "billing",
  "vercel",
  "www1",
  "webmail",
];

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.includes(slug);
}

/** null when the (already trimmed + lowercased) slug is usable. */
export function slugProblem(slug: string): "invalid" | "reserved" | null {
  if (!SLUG_RE.test(slug)) return "invalid";
  if (isReservedSlug(slug)) return "reserved";
  return null;
}

/**
 * Georgian (Mkhedruli) → Latin, national romanization without apostrophes
 * (ღ gh, ყ q, შ sh, ჩ/ჭ ch, ც/წ ts, ძ dz, ხ kh, ჟ zh). Mtavruli capitals
 * (U+1C90…) are folded to Mkhedruli first.
 */
const GEORGIAN_TO_LATIN: Record<string, string> = {
  ა: "a",
  ბ: "b",
  გ: "g",
  დ: "d",
  ე: "e",
  ვ: "v",
  ზ: "z",
  თ: "t",
  ი: "i",
  კ: "k",
  ლ: "l",
  მ: "m",
  ნ: "n",
  ო: "o",
  პ: "p",
  ჟ: "zh",
  რ: "r",
  ს: "s",
  ტ: "t",
  უ: "u",
  ფ: "p",
  ქ: "k",
  ღ: "gh",
  ყ: "q",
  შ: "sh",
  ჩ: "ch",
  ც: "ts",
  ძ: "dz",
  წ: "ts",
  ჭ: "ch",
  ხ: "kh",
  ჯ: "j",
  ჰ: "h",
};

/**
 * A slug suggestion from a shop name (admin "new shop" form): Georgian is
 * transliterated, Latin accents dropped, everything else becomes "-", cut to
 * 40 characters. May return "" (e.g. only symbols) or a reserved name; the
 * caller still checks slugProblem().
 */
export function suggestSlug(name: string): string {
  const folded = Array.from(name.normalize("NFC"), (ch) => {
    const code = ch.codePointAt(0)!;
    // Mtavruli U+1C90–U+1CBF → Mkhedruli U+10D0–U+10FF.
    const base =
      code >= 0x1c90 && code <= 0x1cbf ? String.fromCodePoint(code - 0x1c90 + 0x10d0) : ch;
    return GEORGIAN_TO_LATIN[base] ?? base;
  }).join("");
  return folded
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}
