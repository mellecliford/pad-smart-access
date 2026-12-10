import { createFileRoute } from "@tanstack/react-router";
import { PublicShell, Page, Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";

export const Route = createFileRoute("/legal")({ component: Legal });

function Legal() {
  const { lang } = useLang();
  return (
    <PublicShell>
      <Page title={tx(lang, "Privacy and terms", "Confidentialité et conditions")}>
        <Card>
          <div className="space-y-3 text-sm leading-relaxed">
            <p>{tx(lang, "PAD Smart Access stores only what a ticket needs: name, telephone, optional identity number (stored as a keyed hash plus the last four characters), optional company, vehicle plate and optional photograph.", "PAD Smart Access n'enregistre que le nécessaire au titre : nom, téléphone, numéro d'identité facultatif (empreinte et quatre derniers caractères), société, immatriculation et photo facultatives.")}</p>
            <p>{tx(lang, "The full identity number is printed on the badge so the agent can compare it with the card in hand. It is not placed in the code, and it is not written to the audit log. The system does not check documents against a government database.", "Le numéro complet est imprimé sur le titre pour que l'agent le compare avec la pièce. Il n'est pas dans le code, et il n'est pas journalisé. Aucune vérification auprès d'une base gouvernementale n'est faite.")}</p>
            <p>{tx(lang, "The payment page confirms the purchase without contacting MTN or Orange. No mobile-money debit is created. The access ticket issued after that confirmation is valid for checkpoint control in this system. A qualified review of Cameroon Law No. 2024/017 is still required before a real payment operator is connected.", "La page de paiement confirme l'achat sans contacter MTN ou Orange. Aucun débit mobile money n'est créé. Le titre émis ensuite est valable pour le contrôle au poste dans ce système. Un examen qualifié de la loi n° 2024/017 reste nécessaire avant de brancher un opérateur de paiement réel.")}</p>
            <p>{tx(lang, "Port security and clearance rules still apply at the gate.", "Les règles de sûreté et de dédouanement du port s'appliquent toujours à l'entrée.")}</p>
          </div>
        </Card>
      </Page>
    </PublicShell>
  );
}
