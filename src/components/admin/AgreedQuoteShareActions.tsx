"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { getAgreedQuoteAcceptanceLinkAction, sendAgreedQuoteEmailAction } from "@/lib/admin/actions/agreed-quote-actions";
import type { ActionResult } from "@/lib/admin/actions/types";

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path (older mobile browsers)
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** "Share agreed quote": Send Email, Send SMS (inactive until Twilio is configured), Copy Link. */
export default function AgreedQuoteShareActions({
  invitationId,
  active,
  smsConfigured,
  inactiveReason,
}: {
  invitationId: string;
  active: boolean;
  smsConfigured: boolean;
  inactiveReason?: string;
}) {
  const [emailState, emailAction, emailPending] = useActionState<ActionResult | null, FormData>(sendAgreedQuoteEmailAction, null);
  const emailInFlight = useRef(false);
  const [copyState, setCopyState] = useState<"idle" | "copying" | "copied" | "error">("idle");
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyInFlight = useRef(false);

  useEffect(() => {
    if (!emailPending) emailInFlight.current = false;
  }, [emailPending, emailState]);

  async function handleCopy() {
    if (copyInFlight.current) return;
    copyInFlight.current = true;
    setCopyState("copying");
    setCopyError(null);
    try {
      const result = await getAgreedQuoteAcceptanceLinkAction(invitationId);
      if (!result.ok) {
        setCopyState("error");
        setCopyError(result.error);
        return;
      }
      const copied = await copyText(result.url);
      if (!copied) {
        setCopyState("error");
        setCopyError("Couldn't copy automatically. Link: " + result.url);
        return;
      }
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      setCopyState("error");
      setCopyError("Couldn't copy the link right now. Please try again.");
    } finally {
      copyInFlight.current = false;
    }
  }

  const buttonClass = "rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-background-alt disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <section className="mt-6 rounded-2xl border border-border bg-surface p-6" data-testid="agreed-quote-share">
      <h2 className="text-sm font-semibold text-foreground">Share agreed quote</h2>
      {!active && <p className="mt-1 text-xs text-muted">{inactiveReason ?? "Sharing is only available while this invitation is active."}</p>}
      <div className="mt-3 flex flex-wrap items-start gap-3">
        <form
          action={emailAction}
          onSubmit={(event) => {
            if (emailInFlight.current || emailPending) event.preventDefault();
            else emailInFlight.current = true;
          }}
        >
          <input type="hidden" name="invitationId" value={invitationId} />
          <button type="submit" disabled={!active || emailPending} className={buttonClass}>
            {emailPending ? "Sending…" : "Send Email"}
          </button>
          {!emailPending && emailState && (
            <p className={`mt-2 text-sm ${emailState.ok ? "text-emerald-700" : "text-red-600"}`} role={emailState.ok ? "status" : "alert"}>
              {emailState.ok ? (emailState.message ?? "Email sent.") : emailState.error}
            </p>
          )}
        </form>

        <div>
          <button type="button" disabled className={buttonClass} aria-disabled="true" title={smsConfigured ? "SMS sending is not available yet." : "Twilio SMS not configured yet."}>
            Send SMS
          </button>
          <p className="mt-2 text-xs text-muted">{smsConfigured ? "SMS sending is not available yet." : "Twilio SMS not configured yet."}</p>
        </div>

        <div>
          <button type="button" onClick={() => void handleCopy()} disabled={!active || copyState === "copying"} className={buttonClass}>
            {copyState === "copied" ? "Copied!" : copyState === "copying" ? "Copying…" : "Copy Link"}
          </button>
          {copyState === "error" && copyError && (
            <p className="mt-2 break-all text-sm text-red-600" role="alert">
              {copyError}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
