import "server-only";

/** Loose IPv4 / IPv6 shape check; the value is only used as a rate-limit key. */
const IP_RE = /^[0-9A-Fa-f:.[\]]{2,47}(?:%[0-9A-Za-z_.-]{1,20})?$/;

/**
 * Client IP for rate limiting: first `x-forwarded-for` entry, else `x-real-ip`.
 * On Vercel both are set by the platform edge, not the client.
 */
export function clientIpFrom(headers: Pick<Headers, "get">): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return IP_RE.test(forwarded) ? forwarded : null;
  const real = headers.get("x-real-ip")?.trim();
  return real && IP_RE.test(real) ? real : null;
}

/**
 * Shared bucket for requests whose IP is missing or unparseable. Gets the same
 * limits as a single IP, so it is strict on purpose: hiding the IP must never
 * mean "no IP limit".
 */
export const UNKNOWN_IP_KEY = "ip:unknown";

const IPV4_RE = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/;
const HEXTET_RE = /^[0-9a-f]{1,4}$/;

function parseIpv4(s: string): number[] | null {
  if (!IPV4_RE.test(s)) return null;
  const octets = s.split(".").map(Number);
  return octets.every((o) => o <= 255) ? octets : null;
}

/** 8 hextets, or null. Accepts "::" compression and a trailing dotted IPv4. */
function parseIpv6(input: string): number[] | null {
  let s = input.toLowerCase();
  const tail: number[] = [];
  const lastColon = s.lastIndexOf(":");
  if (s.includes(".")) {
    const v4 = parseIpv4(s.slice(lastColon + 1));
    if (!v4 || lastColon < 0) return null;
    tail.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
    s = s.slice(0, lastColon + 1);
    // "::1.2.3.4" → "::" ; "1:2:3:4:5:6:1.2.3.4" → "1:2:3:4:5:6:" → strip the dangling ":".
    if (!s.endsWith("::")) s = s.slice(0, -1);
  }

  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (part === "") return [];
    const groups = part.split(":");
    if (!groups.every((g) => HEXTET_RE.test(g))) return null;
    return groups.map((g) => parseInt(g, 16));
  };
  const head = parse(halves[0]);
  if (!head) return null;
  const wanted = 8 - tail.length;

  if (halves.length === 1) {
    return head.length === wanted ? [...head, ...tail] : null;
  }
  const rest = parse(halves[1]);
  if (!rest || head.length + rest.length >= wanted) return null;
  return [
    ...head,
    ...new Array<number>(wanted - head.length - rest.length).fill(0),
    ...rest,
    ...tail,
  ];
}

/**
 * Rate-limit bucket for a client IP:
 *   IPv4 (optionally with ":port")  → "ip:203.0.113.7"
 *   IPv4-mapped IPv6 (::ffff:a.b.c.d) → the IPv4 bucket
 *   IPv6                            → its /64, "ip:2001:db8:1:2::/64" (one
 *                                     subscriber usually owns a whole /64)
 *   missing or unparseable          → UNKNOWN_IP_KEY
 */
export function ipRateLimitKey(ip: string | null): string {
  if (!ip) return UNKNOWN_IP_KEY;
  let s = ip.trim();

  const withPort = /^(\d+\.\d+\.\d+\.\d+):\d{1,5}$/.exec(s);
  if (withPort) s = withPort[1];
  const v4 = parseIpv4(s);
  if (v4) return `ip:${v4.join(".")}`;

  const bracketed = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(s);
  if (bracketed) s = bracketed[1];
  s = s.replace(/%[0-9A-Za-z_.-]+$/, ""); // zone id, e.g. fe80::1%eth0
  const v6 = parseIpv6(s);
  if (!v6) return UNKNOWN_IP_KEY;

  const mapped = v6.slice(0, 5).every((x) => x === 0) && v6[5] === 0xffff;
  if (mapped) {
    return `ip:${[v6[6] >> 8, v6[6] & 0xff, v6[7] >> 8, v6[7] & 0xff].join(".")}`;
  }
  return `ip:${v6
    .slice(0, 4)
    .map((x) => x.toString(16))
    .join(":")}::/64`;
}
