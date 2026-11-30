import { describe, expect, test } from "vitest";
import { daysBetween, isIsoDate, todayIso } from "./dates";
import { hmacSha256Hex, signedMessage, timingSafeEqual } from "./hmac";

describe("dates", () => {
  test("todayIso uses Abuja time (UTC+1)", () => {
    // 23:30 UTC on 1 Dec is already 2 Dec in Abuja
    expect(todayIso(Date.parse("2026-12-01T23:30:00Z"))).toBe("2026-12-02");
    expect(todayIso(Date.parse("2026-12-01T22:59:00Z"))).toBe("2026-12-01");
  });

  test("isIsoDate accepts only real calendar dates", () => {
    expect(isIsoDate("2026-12-01")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2026-2-1")).toBe(false);
    expect(isIsoDate("01/12/2026")).toBe(false);
  });

  test("daysBetween counts whole days", () => {
    expect(daysBetween("2026-12-01", "2026-12-31")).toBe(30);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
  });
});

describe("hmac", () => {
  test("matches the RFC 4231 test vector", async () => {
    // RFC 4231 test case 2
    expect(await hmacSha256Hex("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });

  test("changing the timestamp or body changes the signature", async () => {
    const base = await hmacSha256Hex("k", signedMessage("100", "{}"));
    expect(await hmacSha256Hex("k", signedMessage("101", "{}"))).not.toBe(base);
    expect(await hmacSha256Hex("k", signedMessage("100", "{ }"))).not.toBe(base);
  });

  test("timingSafeEqual", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "ab")).toBe(false);
  });
});
