"use client";

import { LAYOUT_NOTE_MAX_LENGTH, LAYOUT_NOTE_PROMPT } from "@/lib/pricing/layout-note";

interface LayoutNoteFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

/** Friendly prompt + short note box for unusual bathroom/square-footage layouts. */
export default function LayoutNoteField({ id, value, onChange, disabled }: LayoutNoteFieldProps) {
  return (
    <div className="mt-6 rounded-3xl border border-secondary/40 bg-white p-5 sm:p-6" data-testid="layout-note-prompt">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        {LAYOUT_NOTE_PROMPT} <span className="font-normal text-muted">(optional)</span>
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={LAYOUT_NOTE_MAX_LENGTH}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        placeholder="For example: the half bath is a powder room, or the square footage includes a finished basement."
        className="mt-3 w-full rounded-xl border border-border bg-white px-4 py-3 text-foreground focus:ring-2 focus:ring-primary/50 focus:outline-none"
      />
    </div>
  );
}
