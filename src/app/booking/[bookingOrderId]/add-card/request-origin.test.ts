import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveRequestOrigin } from "./request-origin";

afterEach(() => vi.unstubAllEnvs());

describe("resolveRequestOrigin", () => {
  it("uses a Vercel Preview https origin and never falls back to localhost", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(resolveRequestOrigin("https://cleanperfecto-igjsnnc2d-nivodiyafarms-projects.vercel.app")).toBe(
      "https://cleanperfecto-igjsnnc2d-nivodiyafarms-projects.vercel.app"
    );
  });

  it("uses the production https origin", () => {
    expect(resolveRequestOrigin("https://www.cleanperfecto.com")).toBe("https://www.cleanperfecto.com");
  });

  it("accepts a localhost dev origin", () => {
    expect(resolveRequestOrigin("http://localhost:3000")).toBe("http://localhost:3000");
  });

  it("strips a trailing slash / path and keeps only the origin", () => {
    expect(resolveRequestOrigin("https://preview.example.com/")).toBe("https://preview.example.com");
    expect(resolveRequestOrigin("https://preview.example.com/booking/abc")).toBe("https://preview.example.com");
  });

  it("falls back to getSiteUrl() when the origin is missing or invalid", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.cleanperfecto.com/");
    expect(resolveRequestOrigin(undefined)).toBe("https://www.cleanperfecto.com");
    expect(resolveRequestOrigin("")).toBe("https://www.cleanperfecto.com");
    expect(resolveRequestOrigin("not a url")).toBe("https://www.cleanperfecto.com");
    expect(resolveRequestOrigin("javascript:alert(1)")).toBe("https://www.cleanperfecto.com");
    expect(resolveRequestOrigin("ftp://example.com")).toBe("https://www.cleanperfecto.com");
  });
});
