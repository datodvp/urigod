import { describe, expect, it } from "vitest";
import { UNKNOWN_IP_KEY, clientIpFrom, ipRateLimitKey } from "./client-ip";

const h = (values: Record<string, string>) => new Headers(values);

describe("clientIpFrom", () => {
  it("takes the first x-forwarded-for entry", () => {
    expect(clientIpFrom(h({ "x-forwarded-for": "203.0.113.7, 10.0.0.1, 10.0.0.2" }))).toBe(
      "203.0.113.7",
    );
    expect(clientIpFrom(h({ "x-forwarded-for": "  2001:db8::1 " }))).toBe("2001:db8::1");
  });

  it("falls back to x-real-ip", () => {
    expect(clientIpFrom(h({ "x-real-ip": "198.51.100.4" }))).toBe("198.51.100.4");
    expect(clientIpFrom(h({ "x-forwarded-for": " , ", "x-real-ip": "198.51.100.4" }))).toBe(
      "198.51.100.4",
    );
  });

  it("returns null when nothing usable is present", () => {
    expect(clientIpFrom(h({}))).toBeNull();
    expect(clientIpFrom(h({ "x-forwarded-for": "not an ip" }))).toBeNull();
    expect(clientIpFrom(h({ "x-forwarded-for": "1".repeat(100) }))).toBeNull();
  });
});

describe("ipRateLimitKey", () => {
  it("uses one shared, strict bucket when the IP is unknown or unparseable", () => {
    expect(UNKNOWN_IP_KEY).toBe("ip:unknown");
    for (const ip of [
      null,
      "",
      "garbage",
      "256.1.1.1",
      "1.2.3",
      "1.2.3.4.5",
      "01.2.3.4",
      "2001:db8::1::2",
      "2001:db8:0:0:0:0:0:0:1",
      "12345::1",
      "2001:db8:g::1",
      ":::",
      "1:2:3:4:5:6:7",
    ]) {
      expect(ipRateLimitKey(ip), String(ip)).toBe("ip:unknown");
    }
  });

  it("keeps IPv4 addresses as they are", () => {
    expect(ipRateLimitKey("203.0.113.7")).toBe("ip:203.0.113.7");
    expect(ipRateLimitKey("0.0.0.0")).toBe("ip:0.0.0.0");
    expect(ipRateLimitKey("255.255.255.255")).toBe("ip:255.255.255.255");
  });

  it("buckets IPv6 addresses by their /64 prefix", () => {
    expect(ipRateLimitKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe("ip:2001:db8:1:2::/64");
    expect(ipRateLimitKey("2001:db8:1:2::1")).toBe("ip:2001:db8:1:2::/64");
    expect(ipRateLimitKey("2001:DB8:0001:0002:ffff::")).toBe("ip:2001:db8:1:2::/64");
    expect(ipRateLimitKey("2001:db8::1")).toBe("ip:2001:db8:0:0::/64");
    expect(ipRateLimitKey("::1")).toBe("ip:0:0:0:0::/64");
    expect(ipRateLimitKey("::")).toBe("ip:0:0:0:0::/64");
    expect(ipRateLimitKey("fe80::1%eth0")).toBe("ip:fe80:0:0:0::/64");
    expect(ipRateLimitKey("[2001:db8:1:2::9]")).toBe("ip:2001:db8:1:2::/64");
  });

  it("puts every address of one /64 in the same bucket", () => {
    const a = ipRateLimitKey("2a02:1234:5678:9abc:1::1");
    const b = ipRateLimitKey("2a02:1234:5678:9abc:ffff:ffff:ffff:fffe");
    const c = ipRateLimitKey("2a02:1234:5678:9abd::1");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("treats IPv4-mapped IPv6 addresses as IPv4", () => {
    expect(ipRateLimitKey("::ffff:1.2.3.4")).toBe("ip:1.2.3.4");
    expect(ipRateLimitKey("::FFFF:203.0.113.7")).toBe("ip:203.0.113.7");
    expect(ipRateLimitKey("0:0:0:0:0:ffff:0102:0304")).toBe("ip:1.2.3.4");
    expect(ipRateLimitKey("::ffff:c000:0280")).toBe("ip:192.0.2.128");
    expect(ipRateLimitKey("::ffff:1.2.3.256")).toBe("ip:unknown");
  });

  it("does not treat other embedded-IPv4 forms as IPv4", () => {
    // IPv4-compatible (deprecated) and NAT64 prefixes stay IPv6 buckets.
    expect(ipRateLimitKey("::1.2.3.4")).toBe("ip:0:0:0:0::/64");
    expect(ipRateLimitKey("64:ff9b::1.2.3.4")).toBe("ip:64:ff9b:0:0::/64");
  });
});

describe("ipRateLimitKey with ports", () => {
  it("drops a port from IPv4 and bracketed IPv6", () => {
    expect(ipRateLimitKey("203.0.113.7:51234")).toBe("ip:203.0.113.7");
    expect(ipRateLimitKey("[2001:db8:1:2::9]:443")).toBe("ip:2001:db8:1:2::/64");
  });
});
