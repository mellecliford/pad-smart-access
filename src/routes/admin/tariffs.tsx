import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { decideTariff, getCatalog, listApprovals, proposeTariff } from "@/lib/pad/api";
import { fcfa } from "@/lib/pad/domain";

type Item = Awaited<ReturnType<typeof getCatalog>>["items"][number];
const numOrUndef = (v: string) => (v.trim() === "" ? undefined : Number(v.replace(/[\s\u00a0\u202f]/g, "")));

export const Route = createFileRoute("/admin/tariffs")({ component: Tariffs });

function Tariffs() {
  const [items, setItems] = useState<Awaited<ReturnType<typeof getCatalog>>["items"]>([]);
  const [approvals, setApprovals] = useState<Awaited<ReturnType<typeof listApprovals>>>([]);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("cat_personal");
  const [editing, setEditing] = useState<Item | null>(null);
  const [fDay, setFDay] = useState("");
  const [fWeek, setFWeek] = useState("");
  const [fMonth, setFMonth] = useState("");
  const [note, setNote] = useState("");
  const dayOf = (i: Item) => (i.pricing === "periods" ? i.priceDay : i.pricing === "flat" ? i.amountFlat : null);
  const startEdit = (i: Item) => { setEditing(i); setFDay(""); setFWeek(""); setFMonth(""); setError(""); setNote(""); };
  async function submitPrices() {
    if (!editing) return;
    const day = numOrUndef(fDay), week = numOrUndef(fWeek), month = numOrUndef(fMonth);
    for (const v of [day, week, month]) if (v !== undefined && (!Number.isInteger(v) || v < 0)) { setError("Prices are whole amounts in XAF."); return; }
    if (day === undefined && week === undefined && month === undefined) { setError("Enter at least one price."); return; }
    const r = await proposeTariff({ data: { itemId: editing.id, ...(editing.pricing === "periods" ? { priceDay: day } : { amountFlat: day }), priceWeek: week, priceMonth: month } });
    if (!r.ok) { setError((r as { error?: string }).error ?? "Not saved."); return; }
    setError(""); setNote("Price change proposed. A second person must approve it below before it applies."); setEditing(null); load();
  }
  const load = () => {
    getCatalog().then((c) => setItems(c.items)).catch(() => undefined);
    listApprovals().then(setApprovals).catch((e: Error) => setError(e.message));
  };
  useEffect(() => { load(); }, []);
  const tabs = [
    ["cat_personal", "Personal access"],
    ["cat_vehicle", "Vehicle access"],
    ["cat_company", "Stevedoring and company"],
    ["cat_parking", "Truck parking"],
  ] as const;
  const shown = items.filter((i) => i.categoryId === tab);
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl text-navy">Tariff management</h1>
      <p className="text-sm text-muted">Changes need a second person. Issued tickets keep their original price.</p>
      {error ? <p className="text-danger">{error}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" className={`rounded-md px-3 py-2 text-sm ${tab === id ? "bg-ocean text-card" : "border border-line bg-card text-navy"}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div className="mt-3 overflow-x-auto rounded-card border border-line bg-card">
        <table className="w-full text-left text-sm">
          <thead className="text-muted"><tr><th className="px-3 py-2">Access type</th><th>Daily</th><th>Weekly</th><th>Monthly</th><th>Status</th><th>Version</th><th></th></tr></thead>
          <tbody>
            {shown.map((i) => {
              const cell = (v: number | null) => v != null ? fcfa(v) : i.pricing === "periods" ? <span className="font-semibold text-danger">To be confirmed</span> : "—";
              return (
                <tr key={i.id} className="border-t border-line" data-testid={`admin-tariff-${i.id}`}>
                  <td className="px-3 py-2">{i.nameEn}</td>
                  <td className="tabular-nums">{i.pricing === "bands" ? "By duration" : cell(dayOf(i))}</td>
                  <td className="tabular-nums">{cell(i.priceWeek)}</td>
                  <td className="tabular-nums">{cell(i.priceMonth)}</td>
                  <td>{i.status}</td>
                  <td className="tabular-nums">{i.version}</td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap">
                    <button type="button" data-testid={`admin-tariff-edit-${i.id}`} className="mr-1 rounded-md border border-navy px-2 py-1" onClick={() => startEdit(i)}>Propose prices</button>
                    <button type="button" className="rounded-md border border-line px-2 py-1" onClick={async () => {
                      await proposeTariff({ data: { itemId: i.id, status: i.status === "active" ? "suspended" : "active" } });
                      load();
                    }}>{i.status === "active" ? "Suspend" : "Activate"}</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 ? <p className="p-4 text-sm text-muted">No tariffs in this tab.</p> : null}
      </div>
      {note ? <p className="mt-3 text-sm text-success" data-testid="tariff-note">{note}</p> : null}
      {editing ? (
        <form className="mt-3 space-y-3 rounded-card border border-line bg-card p-4" data-testid="tariff-form" onSubmit={(e) => { e.preventDefault(); submitPrices(); }}>
          <h2 className="font-semibold text-navy">{editing.nameEn}</h2>
          <p className="text-xs text-muted">Each period is its own price. Nothing is multiplied: a week is not seven days at the daily price. Leave a field empty to keep it as it is. {editing.pricing === "periods" ? "A period that is still empty cannot be bought." : "A weekly or monthly price makes that period available for this product."}</p>
          <label className="block text-sm">Daily price (XAF){editing.pricing === "periods" && editing.priceDay == null ? <span className="ml-1 text-danger">to be confirmed</span> : null}
            <input data-testid="tariff-day" className="mt-1 w-full rounded-md border border-line px-3 py-3" inputMode="numeric" placeholder={dayOf(editing) != null ? String(dayOf(editing)) : ""} value={fDay} onChange={(e) => setFDay(e.target.value)} />
          </label>
          <label className="block text-sm">Weekly price (XAF, 7 days){editing.pricing === "periods" && editing.priceWeek == null ? <span className="ml-1 text-danger">to be confirmed</span> : null}
            <input data-testid="tariff-week" className="mt-1 w-full rounded-md border border-line px-3 py-3" inputMode="numeric" placeholder={editing.priceWeek != null ? String(editing.priceWeek) : ""} value={fWeek} onChange={(e) => setFWeek(e.target.value)} />
          </label>
          <label className="block text-sm">Monthly price (XAF, 30 days){editing.pricing === "periods" && editing.priceMonth == null ? <span className="ml-1 text-danger">to be confirmed</span> : null}
            <input data-testid="tariff-month" className="mt-1 w-full rounded-md border border-line px-3 py-3" inputMode="numeric" placeholder={editing.priceMonth != null ? String(editing.priceMonth) : ""} value={fMonth} onChange={(e) => setFMonth(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button type="submit" data-testid="tariff-submit" className="flex-1 rounded-md bg-navy py-3 font-semibold text-card">Propose these prices</button>
            <button type="button" className="rounded-md border border-line px-4 py-3" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      ) : null}
      <h2 className="mt-6 font-semibold">Approvals</h2>
      <ul className="mt-2 space-y-2 text-sm">
        {approvals.map((a) => (
          <li key={a.id} className="rounded-md bg-card p-3">
            {a.kind} · {a.status}{a.itemId ? ` · ${a.itemId}` : ""}
            {a.amountFlat != null ? ` · daily ${fcfa(a.amountFlat)}` : ""}{a.priceDay != null ? ` · daily ${fcfa(a.priceDay)}` : ""}{a.priceWeek != null ? ` · weekly ${fcfa(a.priceWeek)}` : ""}{a.priceMonth != null ? ` · monthly ${fcfa(a.priceMonth)}` : ""}{a.nextStatus ? ` · ${a.nextStatus}` : ""}
            {a.status === "pending" ? (
              <span className="ml-2">
                <button type="button" className="mr-2 text-success" onClick={async () => { const r = await decideTariff({ data: { requestId: a.id, approve: true } }); setError(r.ok ? "" : r.error); load(); }}>Approve</button>
                <button type="button" className="text-danger" onClick={() => decideTariff({ data: { requestId: a.id, approve: false } }).then(load)}>Reject</button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
