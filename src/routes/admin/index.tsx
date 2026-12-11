import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Area, AreaChart, Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { dashboard } from "@/lib/pad/api";
import { doualaLabel, fcfa } from "@/lib/pad/domain";
import { tx, useLang, type Lang } from "@/components/pad/lang";

export const Route = createFileRoute("/admin/")({ component: Overview });

const COLORS = ["#12679b", "#087e80", "#e8b64c", "#8b7cff", "#ff7900", "#0a2844"];

function Overview() {
  const { lang } = useLang();
  const [data, setData] = useState<Awaited<ReturnType<typeof dashboard>> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { dashboard().then(setData).catch((e: Error) => setError(e.message)); }, []);
  if (error) return <p className="p-4 text-danger">{error}</p>;
  if (!data) return <p className="pad-loading">{tx(lang, "Loading the desk…", "Chargement du poste…")}</p>;
  const cards = [
    [tx(lang, "Collected", "Encaissé"), fcfa(data.accessSales)],
    [tx(lang, "Today", "Aujourd'hui"), fcfa(data.todaySales)],
    [tx(lang, "Tickets", "Titres"), String(data.tickets)],
    [tx(lang, "Active now", "Actifs"), String(data.activeTickets)],
    [tx(lang, "Entries", "Entrées"), String(data.entries)],
    [tx(lang, "Exits", "Sorties"), String(data.exits)],
    [tx(lang, "Pending", "En attente"), String(data.pending)],
    [tx(lang, "Open incidents", "Incidents ouverts"), String(data.incidents)],
    [tx(lang, "Denied", "Refusées"), String(data.denied)],
  ];
  return (
    <div className="pad-dash">
      <header>
        <p>{tx(lang, "Port of Douala", "Port de Douala")}</p>
        <h1>{tx(lang, "Operations", "Exploitation")}</h1>
      </header>
      <section className="pad-kpis">
        {cards.map(([label, value]) => (
          <article key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </section>
      <section className="pad-charts">
        <article>
          <h2>{tx(lang, "Collections, 7 days", "Encaissements, 7 jours")}</h2>
          {data.trend.length === 0 ? <Empty lang={lang} /> : (
            <div className="pad-chart">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.trend}>
                  <defs>
                    <linearGradient id="padSales" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#12679b" stopOpacity={0.45} />
                      <stop offset="100%" stopColor="#12679b" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="day" tickLine={false} axisLine={false} />
                  <YAxis tickLine={false} axisLine={false} width={48} />
                  <Tooltip />
                  <Area type="monotone" dataKey="total" stroke="#0a2844" strokeWidth={2} fill="url(#padSales)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>
        <article>
          <h2>{tx(lang, "Payment methods", "Moyens de paiement")}</h2>
          {data.methods.length === 0 ? <Empty lang={lang} /> : (
            <div className="pad-chart">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={data.methods} dataKey="n" nameKey="method" innerRadius={48} outerRadius={72} paddingAngle={3}>
                    {data.methods.map((row, i) => <Cell key={row.method} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>
        <article className="pad-wide">
          <h2>{tx(lang, "Tickets by category", "Titres par catégorie")}</h2>
          {data.categories.length === 0 ? <Empty lang={lang} /> : (
            <div className="pad-chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.categories}>
                  <XAxis dataKey="slug" tickLine={false} axisLine={false} />
                  <YAxis tickLine={false} axisLine={false} width={32} allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="n" radius={[8, 8, 0, 0]} fill="#087e80" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>
      </section>
      <section className="pad-charts">
        <article className="pad-wide">
          <h2>{tx(lang, "Latest movements", "Derniers mouvements")}</h2>
          {data.movements.length === 0 ? <Empty lang={lang} /> : (
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    <th>{tx(lang, "When", "Quand")}</th>
                    <th>{tx(lang, "Person", "Personne")}</th>
                    <th>{tx(lang, "Kind", "Type")}</th>
                    <th>{tx(lang, "Result", "Résultat")}</th>
                    <th>{tx(lang, "Gate", "Poste")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.movements.map((row, i) => (
                    <tr key={`${row.reference}-${row.at}-${i}`}>
                      <td>{doualaLabel(row.at)}</td>
                      <td>{row.holder}<br /><span className="font-mono text-xs">{row.reference}</span></td>
                      <td>{row.kind === "exit" ? tx(lang, "Exit", "Sortie") : tx(lang, "Entry", "Entrée")}</td>
                      <td>{row.result === "authorized" ? tx(lang, "Authorised", "Autorisé") : row.result}</td>
                      <td>{row.gate || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      </section>
    </div>
  );
}

function Empty({ lang }: { lang: Lang }) {
  return <p className="pad-empty">{tx(lang, "Nothing recorded yet.", "Rien d'enregistré pour le moment.")}</p>;
}
