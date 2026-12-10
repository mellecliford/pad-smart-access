import { createFileRoute } from "@tanstack/react-router";
import { PublicShell, Page, Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";

export const Route = createFileRoute("/contact")({ component: Contact });

function Contact() {
  const { lang } = useLang();
  return (
    <PublicShell>
      <Page title={tx(lang, "Contact", "Contact")} lede={tx(lang, "Published by the Port Authority of Douala on pad.cm. This service does not have its own confirmed hotline.", "Publié par le Port Autonome de Douala sur pad.cm. Ce service n'a pas de hotline confirmée.")}>
        <div className="grid gap-3 md:grid-cols-2">
          <Card>
            <h2 className="font-semibold text-navy">Port Autonome de Douala</h2>
            <p className="mt-2 text-sm">Immeuble SIMAR, Centre des affaires maritimes, Bonanjo, Douala</p>
            <p className="text-sm">BP 4020, Douala, Cameroun</p>
            <p className="mt-3 text-sm"><a className="font-semibold text-ocean" href="mailto:pad@pad.cm">pad@pad.cm</a></p>
            <p className="text-sm"><a className="font-semibold text-ocean" href="tel:+237233420133">(+237) 233 420 133</a></p>
          </Card>
          <Card>
            <h2 className="font-semibold text-navy">{tx(lang, "Official pages", "Pages officielles")}</h2>
            <ul className="mt-2 space-y-2 text-sm">
              <li><a className="text-ocean underline" href="https://pad.cm/fr/" target="_blank" rel="noreferrer">{tx(lang, "Port home", "Accueil du port")}</a></li>
              <li><a className="text-ocean underline" href="https://pad.cm/fr/contact/" target="_blank" rel="noreferrer">{tx(lang, "Contact page", "Page contact")}</a></li>
              <li><a className="text-ocean underline" href="https://pad.cm/fr/demande-en-ligne/" target="_blank" rel="noreferrer">{tx(lang, "Request a port visit", "Demander une visite")}</a></li>
              <li><a className="text-ocean underline" href="https://pad.cm/fr/demande-de-titre-dacces-portuaire/" target="_blank" rel="noreferrer">{tx(lang, "Request an access title", "Demander un titre d'accès")}</a></li>
              <li><a className="text-ocean underline" href="https://pad.cm/fr/vue-du-port/" target="_blank" rel="noreferrer">{tx(lang, "The port", "Le port")}</a></li>
              <li><a className="text-ocean underline" href="https://pad.cm/fr/acteurs-portuaires/" target="_blank" rel="noreferrer">{tx(lang, "Port actors", "Acteurs portuaires")}</a></li>
              <li><a className="text-ocean underline" href="https://pad.cm/fr/actualites-medias/" target="_blank" rel="noreferrer">{tx(lang, "News", "Actualités")}</a></li>
              <li><a className="text-ocean underline" href="https://pad.cm/fr/150ans/" target="_blank" rel="noreferrer">{tx(lang, "150 years", "150 ans")}</a></li>
            </ul>
          </Card>
        </div>
      </Page>
    </PublicShell>
  );
}
