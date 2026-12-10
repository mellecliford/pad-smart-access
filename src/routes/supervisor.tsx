import { createFileRoute } from "@tanstack/react-router";
import { staffPageBeforeLoad } from "@/lib/pad/staff-gate";
import { useEffect, useState } from "react";
import { StaffFrame } from "@/components/pad/staff";
import { supervision } from "@/lib/pad/api";
import { doualaLabel } from "@/lib/pad/domain";
import { tx, useLang } from "@/components/pad/lang";

export const Route = createFileRoute("/supervisor")({
  beforeLoad: ({ location }) => staffPageBeforeLoad(location),
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }), component: Page });

function Page() {
  const { lang } = useLang();
  const [data, setData] = useState<Awaited<ReturnType<typeof supervision>> | null>(null);
  useEffect(() => { supervision().then(setData).catch(() => undefined); }, []);
  return (
    <StaffFrame perm="supervisor">
      <div className="grid gap-4 p-4 lg:grid-cols-[280px_1fr]">
        <section className="rounded-card border border-line bg-card p-4">
          <h1 className="font-display text-xl text-navy">{tx(lang, "Checkpoints", "Postes")}</h1>
          <ul className="mt-3 space-y-2">
            {data?.checkpoints.map((c) => (
              <li key={c.id} className="rounded-md border border-line px-3 py-2">
                <p className="font-medium text-navy">{tx(lang, c.nameEn, c.nameFr)}</p>
                <p className="text-sm text-muted">{c.code} · {c.status}</p>
              </li>
            ))}
            {!data ? <li className="text-sm text-muted">{tx(lang, "Loading…", "Chargement…")}</li> : null}
          </ul>
        </section>
        <section>
          <h2 className="font-display text-xl text-navy">{tx(lang, "Recent access", "Accès récents")}</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {data?.recent.length ? data.recent.map((r, i) => (
              <li key={i} className="rounded-card border border-line bg-card p-3">{doualaLabel(r.at)} · {r.reference} · {r.holder} · {r.result}</li>
            )) : <li className="text-muted">{tx(lang, "No access events yet.", "Aucun événement pour le moment.")}</li>}
          </ul>
        </section>
      </div>
    </StaffFrame>
  );
}
