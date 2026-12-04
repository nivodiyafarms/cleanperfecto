import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/google-reviews/heartbeat-check", () => ({
  createSupabaseHeartbeatCheckRepository: vi.fn(() => ({})),
  createResendHeartbeatAlertSender: vi.fn(() => ({})),
  runHeartbeatCheck: vi.fn(),
}));

const { runHeartbeatCheck } = await import("@/lib/google-reviews/heartbeat-check");
const { GET, POST } = await import("./route");

const SECRET = "test-heartbeat-secret";

function makeRequest(method: "GET" | "POST", headersInit?: Record<string, string>): NextRequest {
  return new NextRequest("https://preview.example/api/cron/google-reviews-heartbeat-check", {
    method,
    headers: new Headers(headersInit),
  });
}

beforeEach(() => {
  vi.mocked(runHeartbeatCheck).mockReset();
  process.env.CRON_GOOGLE_REVIEWS_HEARTBEAT_SECRET = SECRET;
  vi.mocked(runHeartbeatCheck).mockResolvedValue({ ok: true, stale: false });
});

afterEach(() => {
  delete process.env.CRON_GOOGLE_REVIEWS_HEARTBEAT_SECRET;
  delete process.env.GOOGLE_REVIEWS_ALERT_EMAIL;
});

describe("/api/cron/google-reviews-heartbeat-check", () => {
  it("returns 401 when secret header is missing", async () => {
    const res = await GET(makeRequest("GET"));
    expect(res.status).toBe(401);
    expect(runHeartbeatCheck).not.toHaveBeenCalled();
  });

  it("returns 401 when secret is wrong", async () => {
    const res = await POST(makeRequest("POST", { "x-cron-secret": "wrong" }));
    expect(res.status).toBe(401);
    expect(runHeartbeatCheck).not.toHaveBeenCalled();
  });

  it("returns 401 when CRON_GOOGLE_REVIEWS_HEARTBEAT_SECRET is unset", async () => {
    delete process.env.CRON_GOOGLE_REVIEWS_HEARTBEAT_SECRET;
    const res = await GET(makeRequest("GET", { authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(401);
    expect(runHeartbeatCheck).not.toHaveBeenCalled();
  });

  it("accepts GET with Authorization: Bearer <secret>", async () => {
    const res = await GET(makeRequest("GET", { authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, stale: false });
    expect(runHeartbeatCheck).toHaveBeenCalledOnce();
  });

  it("accepts POST with x-cron-secret", async () => {
    const res = await POST(makeRequest("POST", { "x-cron-secret": SECRET }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, stale: false });
    expect(runHeartbeatCheck).toHaveBeenCalledOnce();
  });

  it("returns bounded 500 error without leaking details when check throws", async () => {
    vi.mocked(runHeartbeatCheck).mockRejectedValue(new Error("secret=super-sensitive"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await GET(makeRequest("GET", { "x-cron-secret": SECRET }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toEqual({ ok: false, error: "heartbeat_check_failed" });
    expect(JSON.stringify(body)).not.toContain("super-sensitive");
    errorSpy.mockRestore();
  });
});
