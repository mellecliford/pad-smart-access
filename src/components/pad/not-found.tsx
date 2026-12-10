import { Link } from "@tanstack/react-router";
import { tx, useLang } from "@/components/pad/lang";

/** Same page for unknown URLs and for unprefixed / blocked staff addresses. No hint. */
export function NotFoundPage() {
  const { lang } = useLang();
  return (
    <main data-testid="not-found" className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center bg-cloud px-6 text-center text-navy">
      <p className="font-mono text-sm tracking-[0.2em] text-muted">404</p>
      <h1 className="mt-2 font-display text-3xl font-bold">{tx(lang, "Page not found", "Page introuvable")}</h1>
      <p className="mt-3 text-sm text-muted">
        {tx(lang, "This address does not exist on PAD Smart Access.", "Cette adresse n'existe pas sur PAD Smart Access.")}
      </p>
      <Link to="/" className="mt-6 rounded-md bg-navy px-4 py-3 text-sm font-semibold text-card">
        {tx(lang, "Back to tickets", "Retour aux titres")}
      </Link>
    </main>
  );
}
