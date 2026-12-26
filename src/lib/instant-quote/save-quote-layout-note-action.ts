"use server";

import { saveQuoteLayoutNote, type SaveQuoteLayoutNoteResult } from "./save-quote-layout-note";

/** Server action used by the manual-review view to save a customer's layout note. */
export async function saveQuoteLayoutNoteAction(quoteId: string, note: string): Promise<SaveQuoteLayoutNoteResult> {
  return saveQuoteLayoutNote(quoteId, note);
}
