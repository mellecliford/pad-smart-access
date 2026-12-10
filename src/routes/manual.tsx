import { createFileRoute } from "@tanstack/react-router";
import { PublicShell, Page, Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";

export const Route = createFileRoute("/manual")({ component: Manual });

const rows: [string, string, string][] = [
  ["Payments", "MTN MoMo and Orange Money through Smobilpay (Maviance S3P API)", "A ticket is issued only after the server verifies SUCCESS with Smobilpay. The owner sets the mode (Simulated, Sandbox, Live) in Admin › Payments."],
  ["Gate control", "Signed QR, camera scanning, manual reference", "With live payments on, simulated and sandbox tickets are refused (red screen)."],
  ["Identity", "ID number and plate checks at entry", "ID numbers are stored as a keyed hash plus the last four digits."],
  ["Audit", "Every staff action and payment event", "Key changes, connection tests and mode switches are logged with the actor."],
  ["Recovery", "Order lookup by reference and phone", "Pending payments are re-checked with Smobilpay; no second debit is ever started."],
];

function Manual() {
  const { lang } = useLang();
  return (
    <PublicShell>
      <Page title={tx(lang, "Operations guide", "Guide d'exploitation")}>
        <div className="space-y-4 text-sm">
          <Card>
            <h2 className="font-display text-xl font-semibold text-navy">{tx(lang, "Architecture", "Architecture")}</h2>
            <p className="mt-2">
              {tx(
                lang,
                "The hosting platform runs this product as a TanStack Start application with Postgres (Neon when deployed, embedded Postgres in the preview). NestJS, Redis and Docker were not added because this environment deploys a single web app. Server functions are the backend. Issued tickets are stored in the database, and a copy is kept on the phone so it can be shown when the connection is weak.",
                "La plateforme exécute ce produit en TanStack Start avec Postgres (Neon au déploiement, Postgres intégré dans l'aperçu). NestJS, Redis et Docker ne sont pas ajoutés car l'hébergement est une application web unique. Les fonctions serveur sont le backend. Les titres émis sont en base, et une copie reste sur le téléphone pour être montrée quand la connexion est faible.",
              )}
            </p>
          </Card>
          <Card>
            <h2 className="font-display text-xl font-semibold text-navy">{tx(lang, "What staff should know", "Ce que les agents doivent savoir")}</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>{tx(lang, "Sign in, claim the first super-administrator role if none exists, then confirm MFA.", "Connectez-vous, revendiquez le premier rôle de super administrateur s'il n'existe pas, puis confirmez le MFA.")}</li>
              <li>{tx(lang, "Assign other people only after they have created an account. You cannot approve your own refund or tariff change.", "Affectez les autres seulement après création de leur compte. Vous ne pouvez pas approuver votre propre remboursement ou tarif.")}</li>
              <li>{tx(lang, "Issued tickets are valid at the gates and checkpoints printed on the card (managed by administrators). Scanning does not consume a ticket. Authorize entry does.", "Les titres émis sont valables aux portes et postes indiqués sur la carte (gérés par les administrateurs). Le scan ne consomme pas le titre. L'autorisation d'entrée, oui.")}</li>
              <li>{tx(lang, "The banner at the top of every staff page shows the payment mode. In Live mode money is real; only the owner can switch modes, with MFA.", "Le bandeau en haut de chaque page agent indique le mode de paiement. En mode réel l'argent est réel ; seul le propriétaire peut changer de mode, avec MFA.")}</li>
            </ul>
          </Card>
          <Card>
            <h2 className="font-display text-xl font-semibold text-navy">{tx(lang, "Service overview", "Vue d'ensemble du service")}</h2>
            <table className="mt-2 w-full text-left">
              <tbody>
                {rows.map(([id, name, note]) => (
                  <tr key={id} className="border-t border-line align-top">
                    <td className="py-2 pr-3 font-semibold">{id}</td>
                    <td className="py-2 pr-3">{name}</td>
                    <td className="py-2 text-muted">{note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card>
            <h2 className="font-display text-xl font-semibold text-navy">{tx(lang, "Threat notes", "Notes de menace")}</h2>
            <p className="mt-2">{tx(lang, "STRIDE focus: spoofed QR (opaque 256-bit token, hashed at rest), tampering with price (server tariff only), repudiation (audit log), information disclosure (masked identity, encrypted ticket secrets), denial of service (lookup limits), elevation (role checks on every staff function, maker-checker on refunds and tariffs). This is not a certification.", "Focus STRIDE : QR usurpé (jeton opaque de 256 bits, hashé), altération du prix (tarif serveur), répudiation (journal), divulgation (identité masquée, secrets du titre chiffrés), déni de service (limites), élévation (rôles et double validation). Ce n'est pas une certification.")}</p>
          </Card>
        </div>
      </Page>
    </PublicShell>
  );
}
