import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PublicShell, Page, Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";
import { fcfa } from "@/lib/pad/domain";
import { getCatalog } from "@/lib/pad/api";
import { starterCatalog } from "@/lib/pad/starter-catalog";

export const Route = createFileRoute("/tariffs")({ component: Tariffs });

function Tariffs() {
  const { lang } = useLang();
  const [data, setData] = useState<Awaited<ReturnType<typeof getCatalog>>>(starterCatalog);
  useEffect(() => {
    getCatalog().then(setData).catch(() => undefined);
  }, []);
  return (
    <PublicShell>
      <Page title={tx(lang, "Tariffs", "Tarifs")} lede={tx(lang, "Published access tariffs for Douala and Bonabéri. The server calculates every amount from this table; nothing is added at payment.", "Tarifs d'accès publiés pour Douala et Bonabéri. Le serveur calcule chaque montant à partir de ce tableau ; rien n'est ajouté au paiement.")}>
        <div className="space-y-4">
          {data?.categories.map((c) => (
            <Card key={c.id}>
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-display text-xl font-semibold text-navy">{lang === "fr" ? c.nameFr : c.nameEn}</h2>
                {c.slug !== "stevedore" ? (
                  <Link to="/buy" search={{ service: c.slug }} className="shrink-0 rounded-md bg-ocean px-3 py-2 text-sm font-semibold text-card">
                    {tx(lang, "Get ticket", "Obtenir le titre")}
                  </Link>
                ) : null}
              </div>
              {(() => {
                const list = data.items.filter((i) => i.categoryId === c.id);
                const byPeriod = list.some((i) => i.pricing === "periods" || i.priceWeek != null || i.priceMonth != null);
                if (byPeriod) {
                  const cell = (i: (typeof list)[number], v: number | null, dayFlat = false) => {
                    if (v != null) return <span className="font-semibold text-navy">{fcfa(v)}</span>;
                    if (i.pricing === "periods") return <span className="text-xs font-semibold text-danger" data-testid="price-tbc">{tx(lang, "To be confirmed", "À confirmer")}</span>;
                    return <span className="text-muted">{dayFlat ? "—" : tx(lang, "Not sold", "Non vendu")}</span>;
                  };
                  return (
                    <div className="mt-3 space-y-2" data-testid="tariff-periods">
                      <div className="grid grid-cols-3 gap-2 px-1 text-xs font-semibold text-muted">
                        <span>{tx(lang, "Daily", "Journaliers")}</span>
                        <span>{tx(lang, "Weekly", "Hebdomadaires")}</span>
                        <span>{tx(lang, "Monthly", "Mensuels")}</span>
                      </div>
                      {list.map((i) => {
                        const day = i.pricing === "periods" ? i.priceDay : i.pricing === "flat" ? i.amountFlat : null;
                        return (
                          <div key={i.id} className="rounded-md border border-line p-2" data-testid={`tariff-row-${i.id}`}>
                            <p className="text-sm font-medium text-navy">{lang === "fr" ? i.nameFr : i.nameEn}{i.taxLabel ? ` (${i.taxLabel})` : ""}</p>
                            {i.pricing === "bands" ? (
                              <p className="mt-1 text-xs tabular-nums text-muted">{tx(lang, "By duration:", "Par durée :")} 0–12 h {fcfa(i.band012 ?? 0)} · 12–24 h {i.band1224 == null ? "—" : fcfa(i.band1224)} · 24–48 h {i.band2448 == null ? "—" : fcfa(i.band2448)}</p>
                            ) : (
                              <div className="mt-1 grid grid-cols-3 gap-2 text-sm tabular-nums">
                                <span data-testid={`price-day-${i.id}`}>{cell(i, day, true)}</span>
                                <span data-testid={`price-week-${i.id}`}>{cell(i, i.priceWeek)}</span>
                                <span data-testid={`price-month-${i.id}`}>{cell(i, i.priceMonth)}</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                }
                return (
                  <div className="mt-3 overflow-x-visible">
                    <table className="w-full min-w-0 table-fixed text-left text-sm">
                      <thead className="text-muted">
                        <tr>
                          <th className="py-2">{tx(lang, "Category", "Catégorie")}</th>
                          <th>{tx(lang, "Flat / 0–12h", "Forfait / 0–12 h")}</th>
                          <th>12–24 h</th>
                          <th>24–48 h</th>
                          <th>{tx(lang, "Extra / 12h", "Supplément / 12 h")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((i) => (
                          <tr key={i.id} className="border-t border-line">
                            <td className="py-2">{lang === "fr" ? i.nameFr : i.nameEn}{i.taxLabel ? ` (${i.taxLabel})` : ""}</td>
                            <td className="tabular-nums">{i.pricing === "flat" ? fcfa(i.amountFlat ?? 0) : fcfa(i.band012 ?? 0)}</td>
                            <td className="tabular-nums">{i.band1224 == null ? "—" : fcfa(i.band1224)}</td>
                            <td className="tabular-nums">{i.band2448 == null ? "—" : fcfa(i.band2448)}</td>
                            <td className="tabular-nums">{i.extraPer12h == null ? "—" : fcfa(i.extraPer12h)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </Card>
          ))}
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            {data?.assumptions.map((a) => <li key={a}>{a}</li>)}
          </ul>
        </div>
      </Page>
    </PublicShell>
  );
}
