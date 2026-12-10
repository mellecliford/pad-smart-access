import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { listIncidents } from "@/lib/pad/api";
import { doualaLabel } from "@/lib/pad/domain";

export const Route = createFileRoute("/admin/incidents")({ component: Incidents });

function Incidents() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listIncidents>>>([]);
  useEffect(() => { listIncidents().then(setRows).catch(() => undefined); }, []);
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl font-bold text-navy">Incidents</h1>
      <ul className="mt-3 space-y-2 text-sm">
        {rows.map((r) => <li key={r.id} className="rounded-md bg-card p-3">{r.summary} · {r.ticketRef} · {doualaLabel(r.createdAt)}</li>)}
        {rows.length === 0 ? <li className="text-muted">No incidents.</li> : null}
      </ul>
    </div>
  );
}
