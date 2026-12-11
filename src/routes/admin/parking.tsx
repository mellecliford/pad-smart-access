import { createFileRoute } from "@tanstack/react-router";
import { useClientQuery } from "@/lib/use-client-query";
import { useState } from "react";
import { DeskBars } from "@/components/pad/desk-bars";
import { listParking } from "@/lib/pad/api";
import { doualaLabel, fcfa } from "@/lib/pad/domain";

export const Route = createFileRoute("/admin/parking")({ component: Parking });

function Parking() {
  const query = useClientQuery(["admin", "parking"], () => listParking());
  const rows = query.data ?? [];
  const [tab, setTab] = useState("all");
  const shown = rows.filter((r) => tab === "all" || r.status === tab);
  const counts = {
    active: rows.filter((r) => r.status === "active").length,
    overdue: rows.filter((r) => r.status === "overdue").length,
    completed: rows.filter((r) => r.status === "completed").length,
    scheduled: rows.filter((r) => r.status === "scheduled").length,
  };
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl text-navy">Truck parking</h1>
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Active", counts.active],
          ["Overdue", counts.overdue],
          ["Completed", counts.completed],
          ["Scheduled", counts.scheduled],
        ].map(([label, n]) => (
          <article key={String(label)} className="rounded-card border border-line bg-card p-4">
            <p className="text-xs text-muted">{label}</p>
            <p className="mt-1 font-display text-2xl tabular-nums text-navy">{n}</p>
          </article>
        ))}
      </div>
      <section className="pad-charts">
        <article className="pad-wide">
          <h2>Sessions by status</h2>
          <DeskBars
            data={[
              { status: "Active", n: counts.active },
              { status: "Overdue", n: counts.overdue },
              { status: "Scheduled", n: counts.scheduled },
              { status: "Completed", n: counts.completed },
            ]}
            xKey="status"
            yKey="n"
            color="#12679b"
          />
        </article>
      </section>
      <div className="mt-3 flex gap-2 text-sm">
        {["all", "active", "scheduled", "overdue", "completed"].map((t) => (
          <button key={t} type="button" className={`rounded-md px-3 py-2 ${tab === t ? "bg-navy text-card" : "bg-card"}`} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-muted"><tr><th>Plate</th><th>Category</th><th>Entry</th><th>Expires</th><th>Paid</th><th>Extra due</th><th>Status</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="py-2">{r.plate}</td><td>{r.category}</td><td>{r.enteredAt ? doualaLabel(r.enteredAt) : "—"}</td>
                <td>{doualaLabel(r.expiresAt)}</td><td className="tabular-nums">{fcfa(r.amountPaid)}</td><td>{fcfa(r.extraDue)}</td>
                <td className={r.status === "overdue" ? "text-danger" : "text-success"}>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 ? <p className="mt-4 text-sm text-muted">No parking sessions.</p> : null}
      </div>
    </div>
  );
}
