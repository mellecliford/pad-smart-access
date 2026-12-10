import { tx, useLang } from "@/components/pad/lang";

/** Small "draft restored" banner with a Clear action. */
export function DraftNotice({ onClear, onDismiss, note }: { onClear: () => void; onDismiss?: () => void; note?: string }) {
  const { lang } = useLang();
  return (
    <div role="status" data-testid="draft-restored" className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-ocean/40 bg-ocean/10 px-3 py-2 text-sm text-navy">
      <span className="flex-1">
        {tx(lang, "Draft restored. You can continue where you stopped.", "Brouillon restauré. Vous pouvez reprendre où vous étiez.")}
        {note ? <span className="block text-xs text-muted">{note}</span> : null}
      </span>
      <button type="button" className="rounded-md border border-navy px-2 py-1 text-xs font-semibold" onClick={onClear}>{tx(lang, "Clear", "Effacer")}</button>
      {onDismiss ? <button type="button" className="px-1 text-xs text-muted" aria-label={tx(lang, "Hide", "Masquer")} onClick={onDismiss}>✕</button> : null}
    </div>
  );
}
