import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { paymentCenter, recentPayments, saveSimulation, seedSynthetic, suspendPurchases } from "@/lib/pad/api";
import { fcfa } from "@/lib/pad/domain";

export const Route = createFileRoute("/admin/payments/simulation")({ component: Sim });

function Sim() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof recentPayments>>>([]);
  const [outcome, setOutcome] = useState("success");
  const [responseMs, setResponseMs] = useState(700);
  const [delayMs, setDelayMs] = useState(15000);
  const [providerAvailable, setProvider] = useState(true);
  const [message, setMessage] = useState("");
  const [devTools, setDevTools] = useState(false);
  useEffect(() => {
    paymentCenter().then((c) => {
      setOutcome(String(c.simulation.outcome ?? "success"));
      setProvider(Boolean(c.providerAvailable.available ?? true));
      setResponseMs(Number(c.responseMs.ms ?? 700));
      setDelayMs(Number(c.delayMs.ms ?? 15000));
      setDevTools(Boolean(c.devTools));
    }).catch((e: Error) => setMessage(e.message));
    recentPayments({ data: { environment: "simulation" } }).then(setRows).catch(() => undefined);
  }, []);
  return (
    <div className="p-4">
      <p className="inline-flex rounded-full bg-warning/15 px-2 py-1 text-xs font-medium text-warning">Simulated provider — no money moves</p>
      <h1 className="mt-3 font-display text-2xl font-bold text-navy">Simulated payment provider</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted">Used for development, training and counter rehearsals. These settings have no effect when the payment mode is Sandbox or Live. When Live is on, simulated tickets do not open the gate.</p>
      <form className="mt-4 grid max-w-lg gap-3" onSubmit={async (e) => {
        e.preventDefault();
        const res = await saveSimulation({ data: { outcome: outcome as "success", responseMs, delayMs, providerAvailable } });
        setMessage(res.ok ? "Saved" : "Not saved");
      }}>
        <label className="text-sm">Default outcome
          <select className="mt-1 w-full rounded-md border border-line px-3 py-3" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            {["success", "failed", "pending", "cancelled", "insufficient", "timeout", "delayed", "amount_mismatch", "reversal", "provider_unavailable", "duplicate_notification"].map((o) => <option key={o}>{o}</option>)}
          </select>
        </label>
        <label className="text-sm">Response delay ms
          <input className="mt-1 w-full rounded-md border border-line px-3 py-3" type="number" value={responseMs} onChange={(e) => setResponseMs(Number(e.target.value))} />
        </label>
        <label className="text-sm">Delayed confirmation ms
          <input className="mt-1 w-full rounded-md border border-line px-3 py-3" type="number" value={delayMs} onChange={(e) => setDelayMs(Number(e.target.value))} />
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={providerAvailable} onChange={(e) => setProvider(e.target.checked)} /> Provider available</label>
        <button className="rounded-md bg-navy py-3 font-semibold text-card" type="submit">Save simulation settings</button>
      </form>
      <div className="mt-4 flex gap-2">
        {devTools ? <button type="button" className="rounded-md border border-navy px-3 py-2 text-sm" onClick={async () => setMessage(JSON.stringify(await seedSynthetic()))}>Create synthetic activity (dev)</button> : null}
        <button type="button" className="rounded-md border border-danger px-3 py-2 text-sm text-danger" onClick={() => suspendPurchases({ data: { open: false } })}>Suspend new purchases</button>
        <button type="button" className="rounded-md border border-success px-3 py-2 text-sm text-success" onClick={() => suspendPurchases({ data: { open: true } })}>Resume purchases</button>
      </div>
      {message ? <p className="mt-3 text-sm">{message}</p> : null}
      <ul className="mt-4 space-y-2 text-sm">
        {rows.map((r) => <li key={r.reference + r.at} className="rounded-md bg-card p-3">{r.reference} · {r.method} · {fcfa(r.amount)} · {r.status}</li>)}
      </ul>
    </div>
  );
}
