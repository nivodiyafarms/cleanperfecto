/** Small admin badge: "Card on file: Yes" / "Card on file: No". */
export default function CardOnFileBadge({ cardOnFile }: { cardOnFile: boolean }) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
        cardOnFile ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-amber-300 bg-amber-50 text-amber-800"
      }`}
    >
      Card on file: {cardOnFile ? "Yes" : "No"}
    </span>
  );
}
