import { describe, expect, it } from "vitest";
import { readAttributionHmacSecret } from "./hmac-secret";

describe("readAttributionHmacSecret", () => {
  it("prefers a dedicated ATTRIBUTION_HMAC_SECRET when long enough", () => {
    const dedicated = "d".repeat(32);
    const fallback = "f".repeat(32);
    expect(readAttributionHmacSecret(dedicated, fallback)).toBe(dedicated);
  });

  it("falls back to RATE_LIMIT_HMAC_SECRET when attribution secret is missing/short", () => {
    const fallback = "f".repeat(32);
    expect(readAttributionHmacSecret(undefined, fallback)).toBe(fallback);
    expect(readAttributionHmacSecret("short", fallback)).toBe(fallback);
  });

  it("returns null when neither secret is usable so capture can skip without blocking quotes", () => {
    expect(readAttributionHmacSecret(undefined, undefined)).toBeNull();
    expect(readAttributionHmacSecret("short", "also-short")).toBeNull();
  });
});
