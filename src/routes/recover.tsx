import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PublicShell, Page, Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";
import { recoverPayment } from "@/lib/pad/api";

export const Route = createFileRoute("/recover")({ component: Recover });

function Recover() {
  const { lang } = useLang();
  const [orderReference, setOrder] = useState("");
  const [phone, setPhone] = useState("");
  const [providerRef, setProvider] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <PublicShell>
      <Page title={tx(lang, "My money was deducted", "Mon argent a été débité")} lede={tx(lang, "We look up the original payment. A second debit is never started.", "Nous recherchons le paiement d'origine. Aucun second débit n'est lancé.")}>
        <Card>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setMessage("");
            try {
              const res = await recoverPayment({ data: { orderReference, phone, providerRef: providerRef || undefined } });
              if (!res.ok) { setMessage(res.error); return; }
              setMessage(res.ticket ? `${tx(lang, "Ticket", "Titre")} ${res.ticket.reference}` : `${res.status}${res.supportReference ? ` · ${res.supportReference}` : ""}`);
            } catch {
              setMessage(tx(lang, "The connection is too weak. Nothing was charged again. Try once the signal returns.", "Connexion trop faible. Aucun nouveau débit. Réessayez quand le signal revient."));
            } finally {
              setBusy(false);
            }
          }}>
            <input className="w-full rounded-md border border-line px-3 py-3" placeholder="ORD-..." value={orderReference} onChange={(e) => setOrder(e.target.value)} required />
            <input className="w-full rounded-md border border-line px-3 py-3" placeholder={tx(lang, "Telephone", "Téléphone")} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required minLength={8} />
            <input className="w-full rounded-md border border-line px-3 py-3" placeholder={tx(lang, "Provider reference (optional)", "Référence opérateur (facultatif)")} value={providerRef} onChange={(e) => setProvider(e.target.value)} />
            <button className="w-full rounded-md bg-navy py-3 font-semibold text-card disabled:opacity-40" type="submit" disabled={busy}>{busy ? tx(lang, "Searching…", "Recherche…") : tx(lang, "Recover", "Récupérer")}</button>
          </form>
          {message ? <p className="mt-3 text-sm">{message}</p> : null}
        </Card>
      </Page>
    </PublicShell>
  );
}
