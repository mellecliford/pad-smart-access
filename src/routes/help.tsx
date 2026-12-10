import { createFileRoute, Link } from "@tanstack/react-router";
import { PublicShell, Page, Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";

export const Route = createFileRoute("/help")({ component: Help });

function Help() {
  const { lang } = useLang();
  const faqs = lang === "fr"
    ? [
        ["Faut-il un compte ?", "Non. L'achat invité est possible. L'e-mail n'est pas obligatoire."],
        ["Le titre hors ligne suffit-il ?", "La copie enregistrée sur ce téléphone s'ouvre sans connexion. Le poste vérifie encore le titre en ligne avant l'entrée."],
        ["Mon argent a été débité sans titre.", "Ouvrez « Mon argent a été débité ». Aucun second paiement n'est lancé."],
        ["Que porte le titre ?", "Le nom, le numéro de la pièce, la période, du début à la fin, le montant et la référence."],
        ["Puis-je envoyer une photo du code ?", "Non. Le code est lié à un titulaire. Une photo ne remplace pas la pièce."],
        ["Est-ce le formulaire de visite du port ?", "Non. Une visite, et un titre d'accès de longue durée, se demandent sur pad.cm. Ce badge est seulement le titre de contrôle du tarif acheté."],
      ]
    : [
        ["Do I need an account?", "No. Guest purchase is available. Email is not required."],
        ["Is an offline ticket enough?", "The copy saved on this phone opens without a connection. The checkpoint still checks it live before entry."],
        ["Money left my account and I have no ticket.", "Open “My money was deducted”. A second payment is never started."],
        ["What is printed on the badge?", "The name, the identity number, the period from start to end, the amount, and the reference."],
        ["Can I send a photo of the code to someone else?", "No. The code belongs to one holder. A photograph does not replace the identity card."],
        ["Is this the port’s visit form?", "No. A visit, and a long-term access title, are requested on pad.cm. This badge is only the checkpoint ticket for the tariff you bought."],
      ];
  return (
    <PublicShell>
      <Page title={tx(lang, "Help", "Aide")}>
        <div className="grid gap-3">
          {faqs.map(([q, a]) => <Card key={q}><h2 className="font-semibold text-navy">{q}</h2><p className="mt-1 text-sm">{a}</p></Card>)}
          <Link to="/recover" className="rounded-md bg-ocean px-4 py-3 text-center font-semibold text-card">{tx(lang, "My money was deducted", "Mon argent a été débité")}</Link>
        </div>
      </Page>
    </PublicShell>
  );
}
