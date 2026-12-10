import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { listAudit } from "@/lib/pad/api";
import { doualaLabel } from "@/lib/pad/domain";

export const Route = createFileRoute("/admin/audit")({ component: Audit });

function Audit() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listAudit>>>([]);
  useEffect(() => { listAudit().then(setRows).catch(() => undefined); }, []);
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl font-bold text-navy">Audit log</h1>
      <ul className="mt-3 space-y-2 text-sm">
        {rows.map((r) => <li key={r.id} className="rounded-md bg-card p-3">{doualaLabel(r.at)} · {r.action} · {r.outcome} · {r.recordRef}</li>)}
      </ul>
    </div>
  );
}
