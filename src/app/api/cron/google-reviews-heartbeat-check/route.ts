import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { isCronRequestAuthorized } from "@/lib/notifications/cron-auth";
import { extractCronSecretFromHeaders } from "@/lib/google-reviews/sync-health";
import {
  createResendHeartbeatAlertSender,
  createSupabaseHeartbeatCheckRepository,
  runHeartbeatCheck,
} from "@/lib/google-reviews/heartbeat-check";

export const runtime = "nodejs";

async function handleHeartbeatCheck(request: NextRequest): Promise<NextResponse> {
  const providedSecret = extractCronSecretFromHeaders(request.headers);
  if (!isCronRequestAuthorized(providedSecret, process.env.CRON_GOOGLE_REVIEWS_HEARTBEAT_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const repo = createSupabaseHeartbeatCheckRepository();
    const sender = createResendHeartbeatAlertSender();
    const recipientEmail = process.env.GOOGLE_REVIEWS_ALERT_EMAIL?.trim() || null;
    const result = await runHeartbeatCheck({
      now: new Date(),
      repo,
      sender,
      recipientEmail,
    });
    return NextResponse.json(result);
  } catch {
    console.error("[google-reviews] heartbeat_check_failed");
    return NextResponse.json({ ok: false, error: "heartbeat_check_failed" }, { status: 500 });
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleHeartbeatCheck(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handleHeartbeatCheck(request);
}
