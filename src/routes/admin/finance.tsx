import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { listPayments } from "@/lib/pad/api";
import { doualaLabel, fcfa } from "@/lib/pad/domain";

export const Route = createFileRoute("/admin/finance")({ component: Finance });

function Finance() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listPayments>>>([]);
  const [error, setError] = useState("");
  useEffect(() => { listPayments().then(setRows).catch((e: Error) => setError(e.message)); }, []);
  const live = rows.filter((r) => r.environment === "live" && r.status === "succeeded").reduce((s, r) => s + r.amount, 0);
  const test = rows.filter((r) => r.environment !== "live" && r.status === "succeeded").reduce((s, r) => s + r.amount, 0);
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl font-bold text-navy">Finance and reconciliation</h1>
      <p className="text-sm text-muted">Only payments made in Live mode are real mobile-money collections through Smobilpay. Simulated and Sandbox payments are listed for traceability and are excluded from settlement.</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <article className="rounded-card border border-line bg-card p-4 shadow-quiet"><p className="text-xs text-muted">Live collections (confirmed)</p><p className="text-xl font-medium tabular-nums text-navy">{fcfa(live)}</p></article>
        <article className="rounded-card border border-line bg-card p-4 shadow-quiet"><p className="text-xs text-muted">Simulated / sandbox (not money)</p><p className="text-xl font-medium tabular-nums text-muted">{fcfa(test)}</p></article>
      </div>
      {error ? <p className="text-danger">{error}</p> : null}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-muted"><tr><th>Order</th><th>Holder</th><th>Amount</th><th>Method</th><th>Env</th><th>Status</th><th>Reconciliation</th><th>When</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="py-2">{r.orderRef}</td><td>{r.holder}</td><td className="tabular-nums">{fcfa(r.amount)}</td>
                <td>{r.method}</td><td>{r.environment}</td><td>{r.status}</td><td>{r.reconciliation}</td><td>{doualaLabel(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="mt-3 rounded-md border border-navy px-3 py-2 text-sm" onClick={() => {
        const header = "order,holder,amount,method,environment,status,reconciliation\n";
        const body = rows.map((r) => [r.orderRef, r.holder, r.amount, r.method, r.environment, r.status, r.reconciliation].join(",")).join("\n");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([header + body], { type: "text/csv" }));
        a.download = "pad-payments.csv";
        a.click();
      }}>Export CSV</button>
    </div>
  );
}
