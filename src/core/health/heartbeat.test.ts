import { describe, expect, it } from "vitest";
import { isHeartbeatStale } from "./heartbeat";

const NOW = new Date("2026-12-07T10:00:00.000Z");

describe("isHeartbeatStale", () => {
  it("is stale when the job never ran", () => {
    expect(isHeartbeatStale(null, NOW, 15)).toBe(true);
  });

  it("is fresh up to and including exactly the limit", () => {
    expect(isHeartbeatStale("2026-12-07T09:55:00.000Z", NOW, 15)).toBe(false);
    expect(isHeartbeatStale("2026-12-07T09:45:00.000Z", NOW, 15)).toBe(false);
  });

  it("is stale one millisecond after the limit", () => {
    expect(isHeartbeatStale("2026-12-07T09:44:59.999Z", NOW, 15)).toBe(true);
  });

  it("treats a timestamp slightly in the future (clock skew) as fresh", () => {
    expect(isHeartbeatStale("2026-12-07T10:00:30.000Z", NOW, 15)).toBe(false);
  });

  it("reads Postgres timestamptz text with an offset", () => {
    expect(isHeartbeatStale("2026-12-07 13:50:00+04", NOW, 15)).toBe(false);
    expect(isHeartbeatStale("2026-12-07 13:40:00+04", NOW, 15)).toBe(true);
  });

  it("is stale for unparseable input", () => {
    expect(isHeartbeatStale("garbage", NOW, 15)).toBe(true);
    expect(isHeartbeatStale("", NOW, 15)).toBe(true);
  });
});
