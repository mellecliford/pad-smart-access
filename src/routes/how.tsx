import { createFileRoute } from "@tanstack/react-router";
import { PublicShell, Page, Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";

export const Route = createFileRoute("/how")({ component: How });

const official = [
  ["Port of Douala–Bonabéri", "https://pad.cm/fr/"],
  ["View of the port", "https://pad.cm/fr/vue-du-port/"],
  ["Visit the port", "https://pad.cm/fr/visiter-le-port/"],
  ["Online visit request", "https://pad.cm/fr/demande-en-ligne/"],
  ["Official access-title request", "https://pad.cm/fr/demande-de-titre-dacces-portuaire/"],
  ["Port actors", "https://pad.cm/fr/acteurs-portuaires/"],
  ["News", "https://pad.cm/fr/actualites-medias/"],
  ["150 years of the port", "https://pad.cm/fr/150ans/"],
  ["Contact", "https://pad.cm/fr/contact/"],
];

function How() {
  const { lang } = useLang();
  const steps = lang === "fr"
    ? [
        ["Choisir un service", "Accès personnel, véhicule, stationnement ou société. Le prix de départ est celui du tableau affiché, pas une estimation."],
        ["Vérifier le tarif", "Le serveur calcule le montant. La durée choisie a son propre prix. Aucune taxe n'est inventée."],
        ["Payer", "MTN MoMo ou Orange Money via Smobilpay. Vous validez le paiement sur votre téléphone avec votre code. Le titre n'est émis qu'après la confirmation de l'opérateur."],
        ["Recevoir le titre", "Le badge porte le nom, la période et le code. Le code contient seulement la référence, pour qu'un téléphone au poste le lise vite."],
        ["Contrôle au poste", "L'agent lit la référence, compare l'identité et n'autorise l'entrée qu'ensuite. Le scan ne consomme pas le titre."],
      ]
    : [
        ["Choose a service", "Personal, vehicle, parking or company access. The starting price is the published tariff, not an estimate."],
        ["Check the tariff", "The server calculates the amount. The duration you pick has its own price. No tax is invented."],
        ["Pay", "MTN MoMo or Orange Money through Smobilpay. You approve the payment on your phone with your PIN. The ticket is issued only after the operator confirms the payment."],
        ["Receive the badge", "The badge shows the name, the period, and the code. The code is only the reference, so a phone at the gate can read it quickly."],
        ["Checkpoint control", "The agent reads the reference, compares identity, and only then authorizes entry. Scanning does not consume the ticket."],
      ];
  return (
    <PublicShell>
      <Page title={tx(lang, "How it works", "Comment ça marche")} lede={tx(lang, "This badge is for checkpoint control in this service. It is not the port authority’s own visit or access-title form.", "Ce titre sert au contrôle dans ce service. Ce n'est pas le formulaire de visite ou de titre d'accès du port lui-même.")}>
        <div className="grid gap-3">
          {steps.map(([t, d]) => (
            <Card key={t}><h2 className="font-semibold text-navy">{t}</h2><p className="mt-1 text-sm text-muted">{d}</p></Card>
          ))}
          <Card>
            <h2 className="font-semibold text-navy">{tx(lang, "What the port publishes", "Ce que le port publie")}</h2>
            <p className="mt-1 text-sm text-muted">{tx(lang, "Douala–Bonabéri is on the Wouri. The authority calls it a reference hub in the Gulf of Guinea, Cameroon’s main maritime gateway, and a corridor for Central Africa. It states compliance with the ISPS code. Hours are not published on those pages.", "Douala–Bonabéri est sur le Wouri. Le port le présente comme un pôle de référence dans le golfe de Guinée, la principale porte maritime du Cameroun, et un corridor pour l'Afrique centrale. Il indique la conformité au code ISPS. Ces pages ne publient pas d'horaires.")}</p>
          </Card>
          <Card>
            <h2 className="font-semibold text-navy">{tx(lang, "On the port authority site", "Sur le site du port")}</h2>
            <ul className="mt-2 space-y-2 text-sm">
              {official.map(([label, href]) => (
                <li key={href}><a className="text-ocean underline" href={href} target="_blank" rel="noreferrer">{label}</a></li>
              ))}
            </ul>
          </Card>
        </div>
      </Page>
    </PublicShell>
  );
}
