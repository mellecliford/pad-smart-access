import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { dashboard } from "@/lib/pad/api";
import { fcfa } from "@/lib/pad/domain";
import { tx, useLang } from "@/components/pad/lang";

export const Route = createFileRoute("/admin/")({ component: Overview });

function Overview() {
  const { lang } = useLang();
  const [data, setData] = useState<Awaited<ReturnType<typeof dashboard>> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { dashboard().then(setData).catch((e: Error) => setError(e.message)); }, []);
  if (error) return <p className="p-4 text-danger">{error}</p>;
  if (!data) return <p className="p-4 text-muted">{tx(lang, "Loading figures…", "Chargement…")}</p>;
  const cards = [
    [tx(lang, "Access sales", "Ventes d'accès"), fcfa(data.accessSales)],
    [tx(lang, "Today", "Aujourd'hui"), fcfa(data.todaySales)],
    [tx(lang, "Tickets", "Titres"), String(data.tickets)],
    [tx(lang, "Active", "Actifs"), String(data.activeTickets)],
    [tx(lang, "Pending payments", "Paiements en attente"), String(data.pending)],
    [tx(lang, "Failed", "Échecs"), String(data.failed)],
    [tx(lang, "Parking active", "Stationnements actifs"), String(data.parkingActive)],
    [tx(lang, "Entries", "Entrées"), String(data.entries)],
    [tx(lang, "Open incidents", "Incidents ouverts"), String(data.incidents)],
  ];
  return (
    <div className="p-4">
      <h1 className="font-display text-2xl font-bold text-navy">{tx(lang, "Administration", "Administration")}</h1>
      <p className="text-sm text-muted">{data.note}</p>
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        {cards.map(([k, v], i) => {
          const tone = ["bg-navy text-card", "bg-teal text-card", "bg-ocean text-card"][i] ?? "border border-line bg-card text-navy";
          return (
            <article key={k} className={`rounded-card p-4 ${tone}`}>
              <p className="text-xs opacity-80">{k}</p>
              <p className="mt-1 font-display text-2xl tabular-nums">{v}</p>
            </article>
          );
        })}
      </div>
      <section className="mt-4 rounded-card border border-line bg-card p-4">
        <h2 className="font-semibold text-navy">{tx(lang, "Access sales, 7 days", "Ventes d'accès, 7 jours")}</h2>
        {data.trend.length === 0 ? (
          <p className="mt-6 text-sm text-muted">{tx(lang, "No paid tickets yet.", "Aucun titre payé.")}</p>
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.trend}>
                <XAxis dataKey="day" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="total" fill="var(--color-ocean)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}
