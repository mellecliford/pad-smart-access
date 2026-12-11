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
      <div className="mt-3 overflow-x-auto">
        <table>
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Result</th><th>Record</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{doualaLabel(r.at)}</td>
                <td>{r.actorName || "—"}</td>
                <td>{r.action}</td>
                <td>{r.outcome}</td>
                <td className="font-mono text-xs">{r.recordRef}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
