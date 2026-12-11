import { createFileRoute } from "@tanstack/react-router";
import { useClientQuery } from "@/lib/use-client-query";
import { useState } from "react";
import { listTickets } from "@/lib/pad/api";
import { doualaLabel, fcfa } from "@/lib/pad/domain";

export const Route = createFileRoute("/admin/tickets")({ component: Tickets });

function Tickets() {
  const [q, setQ] = useState("");
  const query = useClientQuery(["admin", "tickets", q], () => listTickets({ data: { q } }));
  const rows = query.data ?? [];
  const error = query.error instanceof Error ? query.error.message : "";
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl font-bold text-navy">Tickets</h1>
      <input className="mt-3 w-full max-w-md rounded-md border border-line px-3 py-3" value={q} placeholder="Search" onChange={(e) => setQ(e.target.value)} />
      {error ? <p className="text-danger">{error}</p> : null}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-muted"><tr><th>Reference</th><th>Holder</th><th>Item</th><th>Amount</th><th>Status</th><th>Last gate</th><th>Expires</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.reference} className="border-t border-line">
                <td className="py-2 font-mono text-xs">{r.reference}</td><td>{r.holder}</td><td>{r.item}</td>
                <td className="tabular-nums">{fcfa(r.amount)}</td><td>{r.status}{r.openEntry ? " · inside" : ""}</td>
                <td>{r.lastKind ? `${r.lastKind} · ${r.lastResult}` : "—"}</td><td>{doualaLabel(r.expiresAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="mt-4 text-sm text-muted">No tickets yet.</p> : null}
      </div>
    </div>
  );
}
