/**
 * Sanitizes an optional ?city= query parameter for /quote pre-fill.
 * Never pre-fills ZIP code or modifies pricing — only seeds the editable
 * Step 2 city field.
 */
export function sanitizeInitialCity(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") return "";

  const cleaned = value
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "";
  return cleaned.slice(0, 80);
}
