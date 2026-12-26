"use client";

import { useState } from "react";
import { saveQuoteLayoutNoteAction } from "@/lib/instant-quote/save-quote-layout-note-action";
import LayoutNoteField from "./LayoutNoteField";

interface ManualReviewLayoutNoteProps {
  quoteId: string;
  /** Note already saved with the quote request on Step 3 (empty if none). */
  savedNote: string;
  onSaved: (note: string) => void;
  prompt?: string | null;
}

/** Manual-review view: asks for (or confirms) the short layout note. */
export default function ManualReviewLayoutNote({ quoteId, savedNote, onSaved, prompt }: ManualReviewLayoutNoteProps) {
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (savedNote) {
    return (
      <div className="mt-6 rounded-3xl border border-border bg-white p-5 text-left sm:p-6" data-testid="layout-note-saved">
        <p className="text-sm font-medium text-foreground">Thanks — your note about your layout was saved with your request.</p>
        <p className="mt-2 whitespace-pre-line text-sm text-muted">{savedNote}</p>
      </div>
    );
  }

  async function handleSave() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await saveQuoteLayoutNoteAction(quoteId, draft);
      if (result.ok) onSaved(draft.trim());
      else setError(result.message);
    } catch {
      setError("We couldn't save your note right now. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="text-left">
      <LayoutNoteField id="manual-review-layout-note" value={draft} onChange={setDraft} disabled={pending} prompt={prompt} />
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void handleSave()}
        disabled={pending || draft.trim().length === 0}
        data-testid="layout-note-save"
        className="mt-3 inline-flex min-h-12 items-center justify-center rounded-full bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? "Saving your note…" : "Save my note"}
      </button>
    </div>
  );
}
