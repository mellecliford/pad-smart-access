import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { systemHealth } from "@/lib/pad/api";

export const Route = createFileRoute("/admin/health")({ component: Health });

function Health() {
  const [data, setData] = useState<Awaited<ReturnType<typeof systemHealth>> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { systemHealth().then(setData).catch((e: Error) => setError(e.message)); }, []);
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl font-bold text-navy">System health</h1>
      {error ? <p className="text-danger">{error}</p> : null}
      {data ? (
        <ul className="mt-3 space-y-2 text-sm">
          <li className="rounded-md bg-card p-3">Database: {data.database}</li>
          <li className="rounded-md bg-card p-3">Motorcycle tariff check: {data.motoPriceOk ? "1,500 XAF" : "FAILED"}</li>
          <li className="rounded-md bg-card p-3">Payment mode: <strong>{data.paymentMode}</strong> · {data.paymentProvider} · open payments: {data.openPayments}</li>
          <li className="rounded-md bg-card p-3">Notifications: {data.notificationProvider}</li>
          <li className="rounded-md bg-card p-3">Backups: {data.backup}</li>
          <li className="rounded-md bg-card p-3">Purchases open: {String(data.purchasesOpen)}</li>
        </ul>
      ) : null}
      {data ? (
        <section className="mt-4 max-w-xl rounded-md bg-card p-3 text-sm">
          <h2 className="font-semibold text-navy">Production configuration</h2>
          <ul className="mt-2 space-y-1">
            {data.config.map((c) => <li key={c.name} className={c.ok ? "text-success" : "text-danger"}>{c.ok ? "✓" : "✗"} {c.name}</li>)}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
