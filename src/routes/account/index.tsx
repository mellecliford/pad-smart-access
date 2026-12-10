import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PublicShell, Page } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";
import { claimTicket, myAccount, myTickets } from "@/lib/pad/api";
import { doualaLabel, fcfa } from "@/lib/pad/domain";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

export const Route = createFileRoute("/account/")({ component: AccountHome });

function AccountHome() {
  const { lang } = useLang();
  const { user, isPending } = useCurrentUserState();
  const [acc, setAcc] = useState<Awaited<ReturnType<typeof myAccount>> | null>(null);
  const [tickets, setTickets] = useState<Awaited<ReturnType<typeof myTickets>> | null>(null);
  const [ref, setRef] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (isPending) return;
    if (!user) return;
    myAccount().then(setAcc).catch(() => undefined);
    myTickets().then(setTickets).catch(() => undefined);
  }, [user?.id, isPending]);

  if (!isPending && !user) {
    return (
      <PublicShell>
        <Page title={tx(lang, "My account", "Mon compte")} lede={tx(lang, "Optional. You can still buy a ticket without an account.", "Facultatif. Vous pouvez encore acheter un titre sans compte.")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Link to="/account/login" className="rounded-card border border-line bg-card p-4 font-semibold text-navy">{tx(lang, "Sign in", "Se connecter")}</Link>
            <Link to="/account/register" className="rounded-card bg-navy p-4 font-semibold text-card">{tx(lang, "Create an account", "Créer un compte")}</Link>
          </div>
        </Page>
      </PublicShell>
    );
  }

  return (
    <PublicShell>
      <Page title={tx(lang, "My tickets", "Mes titres")} lede={acc?.user?.name || acc?.user?.email || ""}>
        {acc?.account?.kind === "company" ? (
          <p className="mb-3 rounded-md bg-cloud px-3 py-2 text-sm">
            {acc.account.company?.name} · {acc.account.company?.status === "approved" || acc.account.status === "active"
              ? tx(lang, "Company approved", "Société approuvée")
              : acc.account.company?.status === "rejected"
                ? tx(lang, "Company registration was not approved.", "L'inscription de la société n'a pas été approuvée.")
                : tx(lang, "Waiting for staff approval before company tariffs and bulk purchase.", "En attente d'approbation avant les tarifs société et l'achat groupé.")}
            <Link to="/account/company" className="ml-2 font-semibold text-ocean">{tx(lang, "Company desk", "Espace société")}</Link>
          </p>
        ) : null}
        <ul className="space-y-2" data-testid="my-tickets">
          {tickets?.tickets?.length ? tickets.tickets.map((t) => (
            <li key={t.reference} className="rounded-card border border-line bg-card p-3 text-sm">
              <p className="font-semibold text-navy">{lang === "fr" ? t.itemFr : t.itemEn}</p>
              <p className="font-mono text-xs">{t.reference} · {t.idMasked || "—"}</p>
              <p>{t.holderName} · {t.status} · {tx(lang, "Expires", "Expire")} {doualaLabel(t.expiresAt)}</p>
              <p className="tabular-nums">{fcfa(t.amount)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Link to="/ticket/$ref" params={{ ref: t.reference }} className="rounded-md bg-navy px-3 py-2 text-xs font-semibold text-card">{tx(lang, "Open / share / download", "Ouvrir / partager / télécharger")}</Link>
                <Link to="/buy" search={{ service: t.categorySlug || "personal" }} className="rounded-md border border-navy px-3 py-2 text-xs font-semibold">{tx(lang, "Renew", "Renouveler")}</Link>
              </div>
            </li>
          )) : <li className="text-sm text-muted">{tx(lang, "No tickets on this account yet.", "Aucun titre sur ce compte pour l'instant.")}</li>}
        </ul>
        <form className="mt-6 space-y-2 rounded-card border border-line bg-card p-4" onSubmit={async (e) => {
          e.preventDefault();
          const res = await claimTicket({ data: { reference: ref, phone } });
          setNote(res.ok ? tx(lang, "Ticket added to this account.", "Titre ajouté à ce compte.") : (res.error ?? ""));
          if (res.ok) setTickets(await myTickets());
        }}>
          <h2 className="font-semibold text-navy">{tx(lang, "Add a ticket bought as a guest", "Ajouter un titre acheté sans compte")}</h2>
          <input className="w-full rounded-md border border-line px-3 py-3" placeholder="PAD-2026-…" value={ref} onChange={(e) => setRef(e.target.value)} />
          <input className="w-full rounded-md border border-line px-3 py-3" inputMode="tel" placeholder={tx(lang, "Telephone used at purchase", "Téléphone utilisé à l'achat")} value={phone} onChange={(e) => setPhone(e.target.value)} />
          {note ? <p className="text-sm">{note}</p> : null}
          <button className="rounded-md bg-ocean px-4 py-3 font-semibold text-card" type="submit">{tx(lang, "Add", "Ajouter")}</button>
        </form>
      </Page>
    </PublicShell>
  );
}
