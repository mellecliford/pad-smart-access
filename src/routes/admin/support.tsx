import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { listSupport, updateSupport } from "@/lib/pad/api";

export const Route = createFileRoute("/admin/support")({ component: Support });

function Support() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listSupport>>>([]);
  const load = () => listSupport().then(setRows).catch(() => undefined);
  useEffect(() => { load(); }, []);
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl font-bold text-navy">Customer support</h1>
      <ul className="mt-3 space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="rounded-md bg-card p-3">
            <p className="font-semibold">{r.reference} · {r.kind} · {r.status}</p>
            <p>{r.summary}</p>
            <button type="button" className="mt-2 text-ocean" onClick={() => updateSupport({ data: { id: r.id, status: "closed", notes: "Closed" } }).then(load)}>Close</button>
          </li>
        ))}
        {rows.length === 0 ? <li className="text-muted">No cases.</li> : null}
      </ul>
    </div>
  );
}
