import { createFileRoute, Link } from "@tanstack/react-router";
import { PublicShell, Page, Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";

export const Route = createFileRoute("/conditions")({ component: Conditions });

function Conditions() {
  const { lang } = useLang();
  const items = lang === "fr"
    ? [
        ["Un titulaire", "Le titre porte un nom. Une photo du code n'est pas un titre pour une autre personne."],
        ["Une catégorie", "Personnel, véhicule, stationnement ou société. Le poste contrôle la catégorie imprimée."],
        ["Une période", "La date et l'heure de fin sont celles calculées pour le tarif choisi. Rien n'est prolongé en silence."],
        ["Paiement", "Le titre n'est émis qu'après la confirmation du paiement par l'opérateur mobile money. Un paiement non confirmé n'émet aucun titre et ne débite rien."],
        ["Hors ligne", "La copie sur le téléphone s'ouvre sans réseau. L'entrée reste confirmée en ligne par l'agent."],
        ["Ce que ce n'est pas", "Ce n'est pas une visite du Directeur général, ni le titre d'accès de longue durée demandé sur pad.cm."],
      ]
    : [
        ["One holder", "The badge carries one name. A photograph of the code is not a badge for someone else."],
        ["One category", "Personal, vehicle, parking or company. The checkpoint checks the category printed on it."],
        ["One window", "The start and the end are the ones calculated for the tariff you chose. Nothing is extended quietly."],
        ["Payment", "The badge is issued only after the mobile-money operator confirms the payment. A payment that is not confirmed issues no badge and takes no money."],
        ["Offline", "The copy on the phone opens without a network. Entry is still confirmed live by the agent."],
        ["What it is not", "It is not a Director General visit, and not the long-term access title requested on pad.cm."],
      ];
  return (
    <PublicShell>
      <Page title={tx(lang, "Conditions of the badge", "Conditions du titre")} lede={tx(lang, "What the checkpoint credential allows, and what it does not.", "Ce que le titre de contrôle permet, et ce qu'il ne permet pas.")}>
        <div className="grid gap-3">
          {items.map(([title, body]) => (
            <Card key={title}>
              <h2 className="font-semibold text-navy">{title}</h2>
              <p className="mt-1 text-sm text-muted">{body}</p>
            </Card>
          ))}
          <p className="text-sm">
            <Link to="/legal" className="text-ocean underline">{tx(lang, "Privacy and terms", "Confidentialité et conditions")}</Link>
            {" · "}
            <Link to="/help" className="text-ocean underline">{tx(lang, "Help", "Aide")}</Link>
          </p>
        </div>
      </Page>
    </PublicShell>
  );
}
