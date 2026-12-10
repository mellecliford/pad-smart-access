import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PublicShell, Page } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";
import { companyOrders, getCatalog, myAccount, purchaseBulk } from "@/lib/pad/api";
import { fcfa } from "@/lib/pad/domain";
import { doualaToday, isAccessDate, isAccessDateOnOrAfterToday, PAST_ACCESS_DATE_EN, PAST_ACCESS_DATE_FR } from "@/lib/pad/access-date";
import { starterCatalog } from "@/lib/pad/starter-catalog";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

export const Route = createFileRoute("/account/company")({ component: CompanyDesk });

type Holder = { holderName: string; phone: string; idNumber: string; vehiclePlate: string };

function CompanyDesk() {
  const { lang } = useLang();
  const { user, isPending } = useCurrentUserState();
  const [acc, setAcc] = useState<Awaited<ReturnType<typeof myAccount>> | null>(null);
  const [orders, setOrders] = useState<Awaited<ReturnType<typeof companyOrders>> | null>(null);
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof getCatalog>>>(starterCatalog as Awaited<ReturnType<typeof getCatalog>>);
  const [itemId, setItemId] = useState("");
  const [band, setBand] = useState<"" | "0_12" | "12_24" | "24_48">("");
  const [accessDate, setAccessDate] = useState("");
  const [holders, setHolders] = useState<Holder[]>([{ holderName: "", phone: "", idNumber: "", vehiclePlate: "" }]);
  const [method, setMethod] = useState<"mtn" | "orange">("mtn");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user) return;
    myAccount().then(setAcc).catch(() => undefined);
    companyOrders().then(setOrders).catch(() => undefined);
    getCatalog().then(setCatalog).catch(() => undefined);
  }, [user?.id]);
  if (!isPending && !user) {
    return <PublicShell><Page title={tx(lang, "Company desk", "Espace société")}><Link to="/account/login" className="font-semibold text-ocean">{tx(lang, "Sign in", "Se connecter")}</Link></Page></PublicShell>;
  }
  const approved = acc?.account?.company?.status === "approved" || acc?.account?.status === "active";
  const items = catalog.items.filter((i) => i.status === "active" && i.categoryId !== "cat_stevedore");
  const input = "w-full rounded-md border border-line px-3 py-2 text-sm";
  function parseCsv(text: string) {
    const rows = text.split(/\r?\n/).map((l) => l.split(/[,;\t]/).map((c) => c.trim()));
    const start = rows[0]?.[0]?.toLowerCase().includes("name") || rows[0]?.[0]?.toLowerCase().includes("nom") ? 1 : 0;
    const next = rows.slice(start).filter((r) => r[0]).map((r) => ({ holderName: r[0] || "", phone: r[1] || "", idNumber: r[2] || "", vehiclePlate: r[3] || "" }));
    if (next.length) setHolders(next.slice(0, 50));
  }
  return (
    <PublicShell>
      <Page title={tx(lang, "Company desk", "Espace société")} lede={acc?.account?.company?.name || ""}>
        <p className="mb-4 text-sm"><Link to="/account" className="font-semibold text-ocean">{tx(lang, "My tickets", "Mes titres")}</Link></p>
        {!approved ? (
          <p className="rounded-md bg-gold/30 px-3 py-2 text-sm" data-testid="company-pending">{tx(lang, "Staff must approve this company before bulk purchase and company tariffs.", "Le personnel doit approuver cette société avant l'achat groupé et les tarifs société.")}</p>
        ) : (
          <form className="space-y-3 rounded-card border border-line bg-card p-4" data-testid="bulk-purchase" onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true); setNote("");
            try {
              if (!isAccessDate(accessDate)) {
                setNote(tx(lang, "Choose the access date to continue.", "Choisissez la date d'accès pour continuer."));
                return;
              }
              if (!isAccessDateOnOrAfterToday(accessDate)) {
                setNote(tx(lang, PAST_ACCESS_DATE_EN, PAST_ACCESS_DATE_FR));
                return;
              }
              const first = holders[0];
              const res = await purchaseBulk({ data: {
                tariffItemId: itemId,
                accessDate,
                holderName: first.holderName,
                phone: first.phone,
                idType: "cni",
                method,
                term: "day",
                band: band || undefined,
                idempotencyKey: `bulk-${Date.now()}`,
                simulationOutcome: "success",
                holders: holders.map((h) => ({ holderName: h.holderName, phone: h.phone, idType: "cni" as const, idNumber: h.idNumber || undefined, vehiclePlate: h.vehiclePlate || undefined })),
              } });
              setNote(res.ok ? tx(lang, `${res.issued} ticket(s) issued. Total ${fcfa(res.total ?? 0)}.`, `${res.issued} titre(s) émis. Total ${fcfa(res.total ?? 0)}.`) : (res.error ?? "Error"));
              if (res.ok) setOrders(await companyOrders());
            } catch (err) {
              setNote(err instanceof Error ? err.message : "Error");
            } finally { setBusy(false); }
          }}>
            <h2 className="font-display text-lg font-bold text-navy">{tx(lang, "Bulk purchase", "Achat groupé")}</h2>
            <p className="text-xs text-muted">{tx(lang, "CSV columns: name, phone, ID number, plate. Maximum 50.", "Colonnes CSV : nom, téléphone, n° de pièce, immatriculation. Maximum 50.")}</p>
            <select className={input} value={itemId} onChange={(e) => { setItemId(e.target.value); setBand(""); }}>
              <option value="">{tx(lang, "Choose a tariff", "Choisir un tarif")}</option>
              {items.map((i) => <option key={i.id} value={i.id}>{lang === "fr" ? i.nameFr : i.nameEn}</option>)}
            </select>
            {items.find((i) => i.id === itemId)?.pricing === "bands" ? (
              <div className="flex flex-wrap gap-2">
                {([["0_12", "0–12 h"], ["12_24", "12–24 h"], ["24_48", "24–48 h"]] as const).map(([id, label]) => (
                  <button type="button" key={id} className={`rounded-md border px-3 py-2 text-sm ${band === id ? "border-ocean ring-2 ring-ocean" : "border-line"}`} onClick={() => setBand(id)}>{label}</button>
                ))}
              </div>
            ) : null}
            <label className="block text-sm">
              {tx(lang, "Access date", "Date d'accès")} <span className="text-danger" aria-hidden>*</span>
              <input
                className={input}
                type="date"
                required
                data-testid="access-date"
                aria-required="true"
                min={doualaToday()}
                value={accessDate}
                onChange={(e) => setAccessDate(e.target.value)}
              />
            </label>
            {!isAccessDate(accessDate) ? (
              <p className="text-sm text-muted" data-testid="access-date-needed">{tx(lang, "Choose the access date to continue.", "Choisissez la date d'accès pour continuer.")}</p>
            ) : !isAccessDateOnOrAfterToday(accessDate) ? (
              <p className="text-sm text-danger" data-testid="access-date-past">{tx(lang, PAST_ACCESS_DATE_EN, PAST_ACCESS_DATE_FR)}</p>
            ) : null}
            <textarea className={input} rows={3} placeholder={tx(lang, "Paste a CSV here, or fill the list below.", "Collez un CSV ici, ou remplissez la liste ci-dessous.")} onChange={(e) => { if (e.target.value.includes(",") || e.target.value.includes("\t")) parseCsv(e.target.value); }} />
            {holders.map((h, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <input className={input} placeholder={tx(lang, "Name", "Nom")} value={h.holderName} onChange={(e) => setHolders(holders.map((x, j) => j === i ? { ...x, holderName: e.target.value } : x))} />
                <input className={input} placeholder={tx(lang, "Phone", "Téléphone")} value={h.phone} onChange={(e) => setHolders(holders.map((x, j) => j === i ? { ...x, phone: e.target.value } : x))} />
                <input className={input} placeholder={tx(lang, "ID number", "N° de pièce")} value={h.idNumber} onChange={(e) => setHolders(holders.map((x, j) => j === i ? { ...x, idNumber: e.target.value } : x))} />
                <input className={input} placeholder={tx(lang, "Plate", "Immatriculation")} value={h.vehiclePlate} onChange={(e) => setHolders(holders.map((x, j) => j === i ? { ...x, vehiclePlate: e.target.value } : x))} />
              </div>
            ))}
            <button type="button" className="text-sm font-semibold text-ocean" onClick={() => setHolders([...holders, { holderName: "", phone: "", idNumber: "", vehiclePlate: "" }])}>{tx(lang, "Add a person or vehicle", "Ajouter une personne ou un véhicule")}</button>
            <div className="flex gap-2">
              <button type="button" className={`rounded-md border px-3 py-2 text-sm ${method === "mtn" ? "border-[#FFCC00] ring-2 ring-[#FFCC00]" : "border-line"}`} onClick={() => setMethod("mtn")}>MTN MoMo</button>
              <button type="button" className={`rounded-md border px-3 py-2 text-sm ${method === "orange" ? "border-[#FF7900] ring-2 ring-[#FF7900]" : "border-line"}`} onClick={() => setMethod("orange")}>Orange Money</button>
            </div>
            {note ? <p className="text-sm">{note}</p> : null}
            <button className="w-full rounded-md bg-ocean py-3 font-semibold text-card disabled:opacity-50" disabled={busy || !itemId || !isAccessDate(accessDate) || !isAccessDateOnOrAfterToday(accessDate)} type="submit">{tx(lang, "Pay and issue tickets", "Payer et émettre les titres")}</button>
          </form>
        )}
        <h2 className="mt-6 font-display text-lg font-bold text-navy">{tx(lang, "Orders and receipts", "Commandes et reçus")}</h2>
        <ul className="mt-2 space-y-2" data-testid="company-orders">
          {orders?.orders?.map((o) => (
            <li key={o.reference} className="rounded-card border border-line bg-card p-3 text-sm">
              <p className="font-mono font-semibold">{o.reference}</p>
              <p>{fcfa(o.total)} · {o.method} · {o.paymentStatus || o.status} · {o.tickets} {tx(lang, "tickets", "titres")} · {o.used} {tx(lang, "used", "utilisés")} · {o.expired} {tx(lang, "expired", "expirés")}</p>
            </li>
          )) || <li className="text-sm text-muted">{tx(lang, "No orders yet.", "Aucune commande pour l'instant.")}</li>}
        </ul>
      </Page>
    </PublicShell>
  );
}
