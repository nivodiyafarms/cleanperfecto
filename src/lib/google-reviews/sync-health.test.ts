import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  HEARTBEAT_STALE_THRESHOLD_MS,
  MAX_ALERT_AGE_MS,
  MAX_ALERT_ATTEMPTS,
  MAX_ALERT_ERROR_LENGTH,
  computeDeadlineTier,
  getChicagoDateKey,
  isHeartbeatStale,
} from "./sync-health";
import {
  runHeartbeatCheck,
  type HeartbeatAlertEmailSender,
  type HeartbeatAlertRow,
  type HeartbeatCheckRepository,
} from "./heartbeat-check";

function createFakeRepo(lastSuccessAt: Date | null): HeartbeatCheckRepository & {
  alerts: Map<string, HeartbeatAlertRow & { lastError: string | null; providerMessageId: string | null; sentAt: Date | null }>;
  insertCalls: number;
} {
  const alerts = new Map<
    string,
    HeartbeatAlertRow & { lastError: string | null; providerMessageId: string | null; sentAt: Date | null }
  >();
  let insertCalls = 0;

  return {
    alerts,
    get insertCalls() {
      return insertCalls;
    },
    async getHealthHeartbeatLastSuccessAt() {
      return lastSuccessAt;
    },
    async insertAlertIfAbsent(input) {
      insertCalls += 1;
      if (alerts.has(input.alertKey)) return;
      alerts.set(input.alertKey, {
        id: `id-${alerts.size + 1}`,
        alertKey: input.alertKey,
        subject: input.subject,
        body: input.body,
        deliveryState: "pending",
        attempts: 0,
        nextAttemptAt: input.now,
        createdAt: input.now,
        lastError: null,
        providerMessageId: null,
        sentAt: null,
      });
    },
    async listDeliverableHeartbeatAlerts(now) {
      const cutoff = now.getTime() - MAX_ALERT_AGE_MS;
      return [...alerts.values()].filter(
        (row) =>
          (row.deliveryState === "pending" || row.deliveryState === "failed") &&
          row.attempts < MAX_ALERT_ATTEMPTS &&
          row.nextAttemptAt.getTime() <= now.getTime() &&
          row.createdAt.getTime() > cutoff
      );
    },
    async markAlertSent(input) {
      for (const row of alerts.values()) {
        if (row.id === input.id) {
          row.deliveryState = "sent";
          row.attempts = input.attempts;
          row.providerMessageId = input.providerMessageId;
          row.lastError = null;
          row.sentAt = input.now;
        }
      }
    },
    async markAlertFailed(input) {
      for (const row of alerts.values()) {
        if (row.id === input.id) {
          row.deliveryState = "failed";
          row.attempts = input.attempts;
          row.lastError = input.lastError;
          row.nextAttemptAt = input.nextAttemptAt;
        }
      }
    },
  };
}

describe("isHeartbeatStale", () => {
  it("treats missing heartbeat as stale", () => {
    expect(isHeartbeatStale(new Date("2026-12-04T18:00:00Z"), null)).toBe(true);
  });

  it("treats exactly 26 hours as fresh and 26 hours + 1ms as stale", () => {
    const lastSuccess = new Date("2026-12-03T16:30:00Z");
    const exactly26h = new Date(lastSuccess.getTime() + HEARTBEAT_STALE_THRESHOLD_MS);
    const over26h = new Date(lastSuccess.getTime() + HEARTBEAT_STALE_THRESHOLD_MS + 1);

    expect(isHeartbeatStale(exactly26h, lastSuccess)).toBe(false);
    expect(isHeartbeatStale(over26h, lastSuccess)).toBe(true);
  });
});

describe("getChicagoDateKey (DST boundaries)", () => {
  it("handles 2026-03-08 spring-forward midnight boundary (CST -> CDT)", () => {
    // 2026-03-08 00:00 CST = 06:00Z; 05:59Z is still 2026-03-07 in Chicago
    expect(getChicagoDateKey(new Date("2026-03-08T05:59:00Z"))).toBe("2026-03-07");
    expect(getChicagoDateKey(new Date("2026-03-08T06:00:00Z"))).toBe("2026-03-08");
  });

  it("handles 2026-11-01 fall-back midnight boundary (CDT -> CST)", () => {
    // 2026-11-01 00:00 CDT = 05:00Z; 04:59Z is still 2026-10-31 in Chicago
    expect(getChicagoDateKey(new Date("2026-11-01T04:59:00Z"))).toBe("2026-10-31");
    expect(getChicagoDateKey(new Date("2026-11-01T05:00:00Z"))).toBe("2026-11-01");
  });

  it("handles 2027-03-14 spring-forward midnight boundary (CST -> CDT)", () => {
    expect(getChicagoDateKey(new Date("2027-03-14T05:59:00Z"))).toBe("2027-03-13");
    expect(getChicagoDateKey(new Date("2027-03-14T06:00:00Z"))).toBe("2027-03-14");
  });
});

describe("computeDeadlineTier", () => {
  const lastSuccess = new Date("2026-11-10T16:00:00Z"); // deadline: 2026-12-10T16:00:00Z

  it("returns null when more than 7 days remain", () => {
    expect(computeDeadlineTier(new Date("2026-12-01T16:00:00Z"), lastSuccess)).toBeNull();
  });

  it("returns deadline_7d, deadline_3d, deadline_1d, and hidden in order", () => {
    expect(computeDeadlineTier(new Date("2026-12-05T16:00:00Z"), lastSuccess)).toBe("deadline_7d");
    expect(computeDeadlineTier(new Date("2026-12-08T16:00:00Z"), lastSuccess)).toBe("deadline_3d");
    expect(computeDeadlineTier(new Date("2026-12-09T17:00:00Z"), lastSuccess)).toBe("deadline_1d");
    expect(computeDeadlineTier(new Date("2026-12-10T16:00:00Z"), lastSuccess)).toBe("hidden");
  });
});

describe("runHeartbeatCheck", () => {
  it("is a no-op when heartbeat is fresh", async () => {
    const now = new Date("2026-12-04T18:00:00Z");
    const repo = createFakeRepo(new Date("2026-12-04T16:30:00Z"));
    let sendCount = 0;
    const sender: HeartbeatAlertEmailSender = {
      async send() {
        sendCount += 1;
        return { sent: true, providerMessageId: "msg-1" };
      },
    };

    const result = await runHeartbeatCheck({ now, repo, sender, recipientEmail: "ops@example.invalid" });
    expect(result).toEqual({ ok: true, stale: false });
    expect(repo.insertCalls).toBe(0);
    expect(sendCount).toBe(0);
  });

  it("logs pending alert and skips send when stale and no recipient is set", async () => {
    const now = new Date("2026-12-04T18:00:00Z");
    const repo = createFakeRepo(null);
    let sendCount = 0;
    const sender: HeartbeatAlertEmailSender = {
      async send() {
        sendCount += 1;
        return { sent: true, providerMessageId: "msg-1" };
      },
    };

    const result = await runHeartbeatCheck({ now, repo, sender, recipientEmail: null });
    expect(result).toEqual({ ok: true, stale: true, delivery: "disabled" });
    expect(sendCount).toBe(0);
    const row = repo.alerts.get("heartbeat_stale:2026-12-04");
    expect(row?.deliveryState).toBe("pending");
    expect(row?.attempts).toBe(0);
  });

  it("sends once and deduplicates a second invocation on the same Chicago day", async () => {
    const now = new Date("2026-12-04T18:00:00Z");
    const repo = createFakeRepo(null);
    const sentKeys: string[] = [];
    const sender: HeartbeatAlertEmailSender = {
      async send(input) {
        sentKeys.push(input.idempotencyKey);
        return { sent: true, providerMessageId: "msg-ok" };
      },
    };

    const first = await runHeartbeatCheck({ now, repo, sender, recipientEmail: "ops@example.invalid" });
    const second = await runHeartbeatCheck({
      now: new Date("2026-12-04T19:00:00Z"),
      repo,
      sender,
      recipientEmail: "ops@example.invalid",
    });

    expect(first).toEqual({ ok: true, stale: true, delivery: "processed", sentCount: 1, failedCount: 0 });
    expect(second).toEqual({ ok: true, stale: true, delivery: "processed", sentCount: 0, failedCount: 0 });
    expect(repo.alerts.size).toBe(1);
    expect(sentKeys).toEqual(["heartbeat_stale:2026-12-04"]);
  });

  it("records bounded failure on Resend error, then retries with the same idempotencyKey and succeeds", async () => {
    const now = new Date("2026-12-04T18:00:00Z");
    const repo = createFakeRepo(null);
    const sentKeys: string[] = [];
    let shouldFail = true;

    const sender: HeartbeatAlertEmailSender = {
      async send(input) {
        sentKeys.push(input.idempotencyKey);
        if (shouldFail) {
          return { sent: false, error: "x".repeat(500) };
        }
        return { sent: true, providerMessageId: "msg-retry-ok" };
      },
    };

    const first = await runHeartbeatCheck({ now, repo, sender, recipientEmail: "ops@example.invalid" });
    expect(first).toEqual({ ok: true, stale: true, delivery: "processed", sentCount: 0, failedCount: 1 });

    const failedRow = repo.alerts.get("heartbeat_stale:2026-12-04");
    expect(failedRow?.deliveryState).toBe("failed");
    expect(failedRow?.attempts).toBe(1);
    expect(failedRow?.lastError?.length).toBe(MAX_ALERT_ERROR_LENGTH);

    // Retry after 1h backoff expires
    shouldFail = false;
    const retry = await runHeartbeatCheck({
      now: new Date("2026-12-04T19:05:00Z"),
      repo,
      sender,
      recipientEmail: "ops@example.invalid",
    });
    expect(retry).toEqual({ ok: true, stale: true, delivery: "processed", sentCount: 1, failedCount: 0 });
    expect(sentKeys).toEqual(["heartbeat_stale:2026-12-04", "heartbeat_stale:2026-12-04"]);
    expect(failedRow?.deliveryState).toBe("sent");
    expect(failedRow?.providerMessageId).toBe("msg-retry-ok");
    expect(failedRow?.attempts).toBe(2);
  });
});

describe("migration and repo safety assertions", () => {
  const repoRoot = process.cwd();
  const migrationPath = path.join(repoRoot, "supabase/migrations/20261204200000_google_reviews_sync_health.sql");
  const sql = readFileSync(migrationPath, "utf8");

  it("contains no cron.schedule, no vault.create_secret, and no insert into vault", () => {
    expect(sql).not.toMatch(/cron\.schedule/i);
    expect(sql).not.toMatch(/cron\.unschedule/i);
    expect(sql).not.toMatch(/vault\.create_secret/i);
    expect(sql).not.toMatch(/insert\s+into\s+vault\./i);
  });

  it("enables row level security on every new table", () => {
    const tables = [...sql.matchAll(/create\s+table\s+if\s+not\s+exists\s+public\.([a-z0-9_]+)/gi)].map((m) => m[1]);
    expect(tables.length).toBe(3);
    for (const table of tables) {
      expect(sql).toMatch(new RegExp(`alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security`, "i"));
    }
  });

  it("pins search_path and revokes public/anon/authenticated execute on every function", () => {
    const fnMatches = [...sql.matchAll(/create\s+or\s+replace\s+function\s+public\.([a-z0-9_]+)\(/gi)];
    expect(fnMatches.length).toBe(5);
    const searchPathMatches = [...sql.matchAll(/set\s+search_path\s*=\s*pg_catalog,\s*public/gi)];
    expect(searchPathMatches.length).toBe(fnMatches.length);

    for (const [, fnName] of fnMatches) {
      expect(sql).toMatch(
        new RegExp(`revoke\\s+all\\s+on\\s+function\\s+public\\.${fnName}\\(timestamptz\\)\\s+from\\s+public,\\s*anon,\\s*authenticated`, "i")
      );
    }
  });

  it("delegates 30-day review deletion only to existing expire_stale_google_reviews()", () => {
    expect(sql).toMatch(/perform\s+public\.expire_stale_google_reviews\(\)/i);
    expect(sql).not.toMatch(/delete\s+from\s+(?:public\.)?google_business_profile_reviews/i);
  });

  it("does not create vercel.json", () => {
    expect(existsSync(path.join(repoRoot, "vercel.json"))).toBe(false);
  });

  it("excludes heartbeat_stale from process_google_reviews_alerts expiry and send queries", () => {
    const fnMatch = sql.match(
      /create\s+or\s+replace\s+function\s+public\.process_google_reviews_alerts[\s\S]*?^\$\$;$/im
    );
    expect(fnMatch).not.toBeNull();
    const fnBody = fnMatch![0];
    const exclusions = fnBody.match(/and\s+alert_type\s*<>\s*'heartbeat_stale'/gi) ?? [];
    expect(exclusions.length).toBeGreaterThanOrEqual(2);
  });

  it("restricts the 48h expired_undelivered update to delivery_state = 'pending' only", () => {
    const expiredUpdateMatch = sql.match(
      /update\s+public\.google_reviews_alert_log[\s\S]*?last_error\s*=\s*'expired_undelivered'[\s\S]*?;/i
    );
    expect(expiredUpdateMatch).not.toBeNull();
    const updateSql = expiredUpdateMatch![0];
    expect(updateSql).toMatch(/where\s+delivery_state\s*=\s*'pending'/i);
    expect(updateSql).not.toMatch(/delivery_state\s+in\s*\(\s*'pending'\s*,\s*'failed'\s*\)/i);
  });
});
