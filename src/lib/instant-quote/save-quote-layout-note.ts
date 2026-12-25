import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { LAYOUT_NOTE_MAX_LENGTH } from "@/lib/pricing/layout-note";

export type SaveQuoteLayoutNoteResult = { ok: true } | { ok: false; message: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GENERIC = "We couldn't save your note right now. Please try again.";

/**
 * Saves a customer's short layout note onto an already-submitted manual-review
 * quote, in the existing quote_requests.message column (no schema change).
 * Only fills an empty message on a manual-review quote, so an existing note
 * is never overwritten. Pricing columns are untouched (they are immutable
 * once the pricing snapshot is set).
 */
export async function saveQuoteLayoutNote(quoteId: string, note: string): Promise<SaveQuoteLayoutNoteResult> {
  const trimmed = typeof note === "string" ? note.trim() : "";
  if (typeof quoteId !== "string" || !UUID_RE.test(quoteId)) return { ok: false, message: GENERIC };
  if (trimmed.length === 0) return { ok: false, message: "Please write a short note about your layout first." };
  if (trimmed.length > LAYOUT_NOTE_MAX_LENGTH) {
    return { ok: false, message: "Please keep your note under " + LAYOUT_NOTE_MAX_LENGTH + " characters." };
  }

  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from("quote_requests")
      .select("id, estimate_type, message")
      .eq("id", quoteId)
      .maybeSingle();
    if (error || !data) return { ok: false, message: GENERIC };
    if (data.estimate_type !== "manual_review") return { ok: false, message: GENERIC };
    if (typeof data.message === "string" && data.message.trim().length > 0) {
      return data.message.trim() === trimmed ? { ok: true } : { ok: false, message: "A note is already saved for this request." };
    }

    const { error: updateError } = await supabase
      .from("quote_requests")
      .update({ message: trimmed })
      .eq("id", quoteId)
      .eq("estimate_type", "manual_review");
    if (updateError) return { ok: false, message: GENERIC };
    return { ok: true };
  } catch {
    return { ok: false, message: GENERIC };
  }
}
