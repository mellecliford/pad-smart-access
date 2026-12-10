import { createFileRoute, Link } from "@tanstack/react-router";
import { Building2, Car, User } from "lucide-react";
import { PublicShell, Page } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";
import { fcfa } from "@/lib/pad/domain";

export const Route = createFileRoute("/access")({ component: Access });

const kinds = [
  { term: "day" as const, icon: User, en: "Daily access", fr: "Accès journalier", den: "One day. Personal access is 1,500 FCFA. Motorcycles are under vehicles.", dfr: "Un jour. L'accès personnel est à 1 500 FCFA. Les motos sont avec les véhicules.", from: 1500, code: "DAY" },
  { term: "week" as const, icon: Car, en: "Weekly", fr: "Hebdomadaire", den: "Seven days. Personal access has its own weekly price.", dfr: "Sept jours. L'accès personnel a son propre prix hebdomadaire.", from: 8350, code: "WK" },
  { term: "month" as const, icon: Building2, en: "Monthly", fr: "Mensuel", den: "Thirty days. Personal access has its own monthly price.", dfr: "Trente jours. L'accès personnel a son propre prix mensuel.", from: 23850, code: "MO" },
];

function Access() {
  const { lang } = useLang();
  return (
    <PublicShell>
      <Page
        title={tx(lang, "Port access", "Accès au port")}
        lede={tx(lang, "Start with the period. Then choose personal, vehicle, parking or company access.", "Commencez par la période. Choisissez ensuite l'accès personnel, véhicule, stationnement ou société.")}
      >
        <p className="mb-4 text-sm text-muted">Wouri, Douala</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {kinds.map((kind) => (
            <Link key={kind.term} to="/buy" search={{ term: kind.term }} preload="intent" className="flex min-h-44 flex-col rounded-pass border border-line bg-card p-5 text-navy">
              <span className="flex items-center justify-between text-ocean">
                <kind.icon className="h-6 w-6" aria-hidden />
                <span className="font-mono text-xs tracking-wide">{kind.code}</span>
              </span>
              <h2 className="mt-4 font-display text-lg">{tx(lang, kind.en, kind.fr)}</h2>
              <p className="mt-2 text-sm text-muted">{tx(lang, kind.den, kind.dfr)}</p>
              <p className="mt-auto pt-4 font-mono text-sm tabular-nums text-navy">{tx(lang, "From", "Dès")} {fcfa(kind.from)}</p>
            </Link>
          ))}
        </div>
      </Page>
    </PublicShell>
  );
}
