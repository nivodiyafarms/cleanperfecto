import { GOOGLE_REVIEW_CONTENT_RETENTION_DAYS } from "./config";

export const HEARTBEAT_STALE_THRESHOLD_MS = 26 * 60 * 60 * 1000;
export const MAX_ALERT_ATTEMPTS = 6;
export const MAX_ALERT_AGE_MS = 48 * 60 * 60 * 1000;
export const MAX_ALERT_ERROR_LENGTH = 300;

export type DeadlineTier = "hidden" | "deadline_1d" | "deadline_3d" | "deadline_7d";

const CHICAGO_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const CHICAGO_TIMESTAMP_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/**
 * Returns YYYY-MM-DD in America/Chicago (DST-safe).
 */
export function getChicagoDateKey(now: Date): string {
  return CHICAGO_DATE_FORMATTER.format(now);
}

export function formatChicagoTimestamp(date: Date): string {
  return `${CHICAGO_TIMESTAMP_FORMATTER.format(date).replace(",", "")} America/Chicago`;
}

/**
 * A health heartbeat is stale if missing or strictly more than 26 hours old.
 * At exactly 26 hours (elapsed === 26h), it is still considered fresh.
 */
export function isHeartbeatStale(now: Date, lastSuccessAt: Date | null): boolean {
  if (!lastSuccessAt) return true;
  return now.getTime() - lastSuccessAt.getTime() > HEARTBEAT_STALE_THRESHOLD_MS;
}

export function computeRetryBackoffMs(attemptNumber: number): number {
  const hour = 60 * 60 * 1000;
  if (attemptNumber <= 1) return 1 * hour;
  if (attemptNumber === 2) return 3 * hour;
  if (attemptNumber === 3) return 6 * hour;
  if (attemptNumber === 4) return 12 * hour;
  return 24 * hour;
}

export function boundErrorText(message: string, maxLength = MAX_ALERT_ERROR_LENGTH): string {
  const trimmed = message.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return trimmed.slice(0, maxLength);
}

export function buildHeartbeatStaleAlert(now: Date, lastSuccessAt: Date | null): {
  alertKey: string;
  alertType: "heartbeat_stale";
  subject: string;
  body: string;
} {
  const dateKey = getChicagoDateKey(now);
  const lastSuccessText = lastSuccessAt ? formatChicagoTimestamp(lastSuccessAt) : "never recorded";

  return {
    alertKey: `heartbeat_stale:${dateKey}`,
    alertType: "heartbeat_stale",
    subject: `CleanPerfecto: Google reviews health heartbeat stale (${dateKey})`,
    body: [
      "The daily Google reviews health check heartbeat is missing or older than 26 hours.",
      `Last successful health check: ${lastSuccessText}.`,
      `Checked at: ${formatChicagoTimestamp(now)}.`,
      "Check pg_cron job google-reviews-health and public.google_reviews_job_heartbeat.",
    ].join("\n"),
  };
}

/**
 * Computes the most severe 30-day retention deadline tier for a given last
 * successful sync timestamp, matching check_google_reviews_health() in SQL.
 */
export function computeDeadlineTier(now: Date, lastSuccessfulSyncAt: Date | null): DeadlineTier | null {
  if (!lastSuccessfulSyncAt) return null;
  const deadlineMs = lastSuccessfulSyncAt.getTime() + GOOGLE_REVIEW_CONTENT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const remainingMs = deadlineMs - now.getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  if (remainingMs <= 0) return "hidden";
  if (remainingMs <= 1 * dayMs) return "deadline_1d";
  if (remainingMs <= 3 * dayMs) return "deadline_3d";
  if (remainingMs <= 7 * dayMs) return "deadline_7d";
  return null;
}

/**
 * Extracts the cron secret from either x-cron-secret or Authorization: Bearer <token>.
 */
export function extractCronSecretFromHeaders(headers: Headers): string | null {
  const xCronSecret = headers.get("x-cron-secret");
  if (xCronSecret !== null) return xCronSecret;

  const auth = headers.get("authorization");
  if (!auth) return null;
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match ? match[1] : null;
}
