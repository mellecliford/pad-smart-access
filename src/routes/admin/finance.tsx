import { createFileRoute } from "@tanstack/react-router";
import { useClientQuery } from "@/lib/use-client-query";
import { DeskBars } from "@/components/pad/desk-bars";
import { listPayments } from "@/lib/pad/api";
import { doualaLabel, fcfa } from "@/lib/pad/domain";

export const Route = createFileRoute("/admin/finance")({ component: Finance });

function Finance() {
  const query = useClientQuery(["admin", "finance"], () => listPayments());
  const rows = query.data ?? [];
  const error = query.error instanceof Error ? query.error.message : "";
  const live = rows.filter((r) => r.environment === "live" && r.status === "succeeded").reduce((s, r) => s + r.amount, 0);
  const test = rows.filter((r) => r.environment !== "live" && r.status === "succeeded").reduce((s, r) => s + r.amount, 0);
  const byMethod = Object.values(
    rows.reduce<Record<string, { method: string; total: number }>>((acc, row) => {
      if (row.status !== "succeeded") return acc;
      const current = acc[row.method] ?? { method: row.method, total: 0 };
      current.total += row.amount;
      acc[row.method] = current;
      return acc;
    }, {}),
  );
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl font-bold text-navy">Finance and reconciliation</h1>
      <p className="text-sm text-muted">Confirmed collections, and the payments still waiting to be matched.</p>
      <div className="pad-kpis">
        <article><span>Confirmed</span><strong>{fcfa(live)}</strong></article>
        <article><span>Other recorded payments</span><strong>{fcfa(test)}</strong></article>
      </div>
      {byMethod.length > 0 ? (
        <section className="pad-charts">
          <article className="pad-wide">
            <h2>Confirmed by method</h2>
            <DeskBars data={byMethod} xKey="method" yKey="total" />
          </article>
        </section>
      ) : null}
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
