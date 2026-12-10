import { createFileRoute, Link } from "@tanstack/react-router";
import { PublicShell } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";
import { fcfa } from "@/lib/pad/domain";

export const Route = createFileRoute("/")({ component: Home });

const services = [
  { term: "day" as const, en: "Daily", fr: "Journalier", den: "Valid for one day. Personal access is 1,500 FCFA.", dfr: "Valable un jour. L'accès personnel est à 1 500 FCFA.", from: 1500 },
  { term: "week" as const, en: "Weekly", fr: "Hebdomadaire", den: "Seven days, at the official weekly price. Personal access is 8,350 FCFA.", dfr: "Sept jours, au prix hebdomadaire officiel. L'accès personnel est à 8 350 FCFA.", from: 8350 },
  { term: "month" as const, en: "Monthly", fr: "Mensuel", den: "Thirty days, at the official monthly price. Personal access is 23,850 FCFA.", dfr: "Trente jours, au prix mensuel officiel. L'accès personnel est à 23 850 FCFA.", from: 23850 },
];

const steps = [
  { en: "Choose your access", fr: "Choisissez l'accès", den: "Person, vehicle, truck parking or company.", dfr: "Personne, véhicule, parking camion ou société." },
  { en: "Pay with Mobile Money", fr: "Payez par Mobile Money", den: "MTN MoMo or Orange Money. Confirm with your PIN.", dfr: "MTN MoMo ou Orange Money. Confirmez avec votre code PIN." },
  { en: "Show your card at the gate", fr: "Présentez votre carte au poste", den: "The agent scans the QR and checks your ID.", dfr: "L'agent scanne le QR et contrôle votre pièce." },
];

function Home() {
  const { lang } = useLang();
  return (
    <PublicShell>
      <section className="bg-card">
        <div className="h-2 bg-[#007A5E]" />
        <div className="h-2 bg-[#CE1126]" />
        <div className="h-2 bg-[#FCD116]" />
        <div className="mx-auto grid max-w-5xl items-center gap-6 px-4 py-8 md:grid-cols-[1fr_16rem]">
          <div>
            <div className="flex items-center gap-3">
              <img src="/brand/pad-logo.png" alt="" className="h-14 w-14 object-contain" />
              <div>
                <p className="text-xs font-semibold tracking-[0.14em] text-muted">RÉPUBLIQUE DU CAMEROUN</p>
                <p className="font-display text-lg leading-tight text-navy">Port Autonome de Douala</p>
              </div>
            </div>
            <h1 className="mt-5 font-display text-3xl text-navy">
              {tx(lang, "Port checkpoint ticket", "Titre de contrôle du port")}
            </h1>
            <p className="mt-3 max-w-xl text-base leading-relaxed">
              {tx(
                lang,
                "Douala Port Security issues this ticket for one person, one service and one period at Douala–Bonabéri. It is not a visitor pass and it is not the long-term access title.",
                "Douala Port Security émet ce titre pour une personne, un service et une période à Douala–Bonabéri. Ce n'est ni une autorisation de visite, ni le titre d'accès de longue durée.",
              )}
            </p>
            <div className="mt-6 flex flex-col gap-2 sm:max-w-md sm:flex-row">
              <Link to="/buy" className="inline-flex min-h-12 items-center justify-center bg-navy px-5 text-sm font-semibold text-card">{tx(lang, "Request a ticket", "Demander un titre")}</Link>
              <Link to="/retrieve" className="inline-flex min-h-12 items-center justify-center border border-navy px-5 text-sm font-semibold text-navy">{tx(lang, "Find a ticket", "Retrouver un titre")}</Link>
            </div>
          </div>
          <figure className="border border-line">
            <img src="/brand/quay.jpg" alt="" className="h-40 w-full object-cover md:h-52" width="721" height="529" />
            <figcaption className="border-t border-line px-3 py-2 text-xs text-muted">
              {tx(lang, "Port of Douala–Bonabéri, on the Wouri.", "Port de Douala–Bonabéri, sur le Wouri.")}
            </figcaption>
          </figure>
        </div>
      </section>
      <section className="border-y border-line bg-cloud" aria-labelledby="steps">
        <div className="mx-auto max-w-5xl px-4 py-6">
          <h2 id="steps" className="font-display text-xl text-navy">{tx(lang, "Three steps, from any phone", "Trois étapes, depuis n'importe quel téléphone")}</h2>
          <ol className="mt-4 grid gap-3 sm:grid-cols-3">
            {steps.map((step, i) => (
              <li key={step.en} className="flex gap-3 rounded-card border border-line bg-card p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy font-display text-card">{i + 1}</span>
                <span>
                  <span className="block font-semibold text-navy">{tx(lang, step.en, step.fr)}</span>
                  <span className="block text-sm text-muted">{tx(lang, step.den, step.dfr)}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm text-muted">
            {tx(lang, "Works on 2G/3G. The ticket is saved on your phone, so it opens even without network.", "Fonctionne en 2G/3G. Le titre est enregistré sur votre téléphone : il s'ouvre même sans réseau.")}{" "}
            <Link to="/verify" className="font-semibold text-ocean underline">{tx(lang, "Check if a card is genuine", "Vérifier si une carte est authentique")}</Link>
          </p>
        </div>
      </section>
      <section className="mx-auto max-w-5xl px-4 py-8">
        <h2 className="font-display text-xl text-navy">{tx(lang, "Periods and personal access price", "Périodes et prix de l'accès personnel")}</h2>
        <div className="mt-3 overflow-hidden border border-line bg-card">
          <div className="grid grid-cols-[7rem_1fr_auto] gap-3 border-b border-line bg-cloud px-4 py-2 text-xs font-semibold tracking-wide text-muted">
            <span>{tx(lang, "Period", "Période")}</span>
            <span>{tx(lang, "What it covers", "Ce qu'elle couvre")}</span>
            <span>{tx(lang, "Person", "Personne")}</span>
          </div>
          {services.map((item) => (
            <Link key={item.term} to="/buy" search={{ term: item.term }} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
              <span className="font-semibold text-navy">{tx(lang, item.en, item.fr)}</span>
              <span className="text-sm text-ink">{tx(lang, item.den, item.dfr)}</span>
              <span className="text-sm font-semibold tabular-nums text-navy">{fcfa(item.from)}</span>
            </Link>
          ))}
        </div>
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <div>
            <h2 className="font-display text-xl text-navy">{tx(lang, "At the gate", "Au poste")}</h2>
            <p className="mt-2 text-sm leading-relaxed">
              {tx(lang, "The holder shows this ticket and the identity document named on it. The agent compares the name, the document type and the number.", "Le titulaire présente ce titre et la pièce indiquée dessus. L'agent compare le nom, le type de pièce et le numéro.")}
            </p>
          </div>
          <div>
            <h2 className="font-display text-xl text-navy">{tx(lang, "Office", "Siège")}</h2>
            <p className="mt-2 text-sm leading-relaxed">
              Port Autonome de Douala<br />
              Immeuble SIMAR, Bonanjo, Douala<br />
              BP 4020<br />
              <a className="text-ocean underline" href="tel:+237233420133">(+237) 233 420 133</a>
              <span> · </span>
              <a className="text-ocean underline" href="https://pad.cm/fr/" target="_blank" rel="noreferrer">pad.cm</a>
            </p>
          </div>
        </div>
        <div className="mt-8 flex flex-wrap items-center gap-8 border border-line bg-card px-4 py-3">
          <p className="text-xs font-semibold tracking-wide text-muted">{tx(lang, "Accepted payment", "Paiement accepté")}</p>
          <img src="/brand/mtn.svg" alt="MTN MoMo" className="h-8 w-auto" />
          <img src="/brand/orange-money.svg" alt="Orange Money" className="h-8 w-auto" />
        </div>
      </section>
    </PublicShell>
  );
}
