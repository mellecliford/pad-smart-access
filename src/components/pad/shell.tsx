import { Link, useRouterState } from "@tanstack/react-router";
import { HelpCircle, Home, Menu, Receipt, Ticket, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { tx, useLang } from "@/components/pad/lang";
import { UserButton } from "@/lib/auth/gates";
import { doualaToday } from "@/lib/pad/access-date";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

const links = [
  { to: "/", en: "Home", fr: "Accueil", exact: true },
  { to: "/access", en: "Access", fr: "Accès", exact: false },
  { to: "/tariffs", en: "Tariffs", fr: "Tarifs", exact: false },
  { to: "/how", en: "How it works", fr: "Comment ça marche", exact: false },
  { to: "/verify", en: "Check a card", fr: "Vérifier", exact: false },
  { to: "/help", en: "Help", fr: "Aide", exact: false },
  { to: "/contact", en: "Contact", fr: "Contact", exact: false },
] as const;

const mobile = [
  { to: "/", icon: Home, en: "Home", fr: "Accueil", exact: true },
  { to: "/tariffs", icon: Receipt, en: "Tariffs", fr: "Tarifs", exact: false },
  { to: "/retrieve", icon: Ticket, en: "My ticket", fr: "Mon titre", exact: false },
  { to: "/help", icon: HelpCircle, en: "Help", fr: "Aide", exact: false },
] as const;

export function PublicShell({ children }: { children: ReactNode }) {
  const { lang, setLang } = useLang();
  const [open, setOpen] = useState(false);
  const { user, isPending } = useCurrentUserState();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const online = useOnline();
  return (
    <div className="min-h-screen bg-cloud text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-navy focus:px-3 focus:py-2 focus:text-card">
        {tx(lang, "Skip to content", "Aller au contenu")}
      </a>
      <header className="sticky top-0 z-20 border-b border-line bg-card">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center gap-3 px-4">
          <Link to="/" className="flex min-w-0 items-center gap-2">
            <img src="/brand/pad-logo.png" alt="Port Autonome de Douala" className="h-10 w-10 shrink-0 object-contain" />
            <span className="min-w-0 leading-tight">
              <span className="block truncate font-display text-sm text-navy">PAD Smart Access</span>
            </span>
          </Link>
          <nav className="ml-auto hidden items-center gap-1 text-sm font-medium text-navy lg:flex">
            {links.map((l) => {
              const active = l.exact ? path === l.to : path.startsWith(l.to);
              return (
                <Link key={l.to} to={l.to} preload="intent" className={`rounded-md px-3 py-2 ${active ? "text-ocean" : "hover:text-ocean"}`}>
                  <span className={active ? "border-b-2 border-gold pb-1" : ""}>{tx(lang, l.en, l.fr)}</span>
                </Link>
              );
            })}
            <LangSwitch lang={lang} setLang={setLang} />
            <Link to="/account" className="rounded-md px-3 py-2 text-ocean">{tx(lang, "My account", "Mon compte")}</Link>
            {!isPending && user ? <UserButton /> : null}
          </nav>
          <div className="ml-auto flex items-center gap-1 lg:hidden">
            <LangSwitch lang={lang} setLang={setLang} compact />
            <button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md" aria-label="Menu" onClick={() => setOpen((v) => !v)}>
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
        {open ? (
          <div className="flex flex-col border-t border-line px-4 py-2 lg:hidden">
            {links.map((l) => (
              <Link key={l.to} to={l.to} preload="intent" className="py-3 text-base font-medium text-navy" onClick={() => setOpen(false)}>
                {tx(lang, l.en, l.fr)}
              </Link>
            ))}
            <Link to="/account" className="py-3 text-base font-medium text-ocean" onClick={() => setOpen(false)}>{tx(lang, "My account", "Mon compte")}</Link>
          </div>
        ) : null}
      </header>
      {!online ? (
        <p className="border-b border-warning/40 bg-warning/15 px-4 py-2 text-sm font-medium text-ink" role="status">
          {tx(lang, "No network. Tickets saved on this phone still open. Payments and checks wait for the network.", "Pas de réseau. Les titres enregistrés sur ce téléphone s'ouvrent quand même. Paiements et vérifications attendent le réseau.")}
        </p>
      ) : null}
      <main id="main" className="pb-24 lg:pb-0">{children}</main>
      <footer className="border-t border-navy bg-navy px-4 pb-28 pt-10 text-sm text-card lg:pb-10">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-4">
          <div className="col-span-2 lg:col-span-1">
            <div className="flex items-center gap-2">
              <img src="/brand/pad-logo.png" alt="" className="h-10 w-10 rounded-sm bg-card object-contain" />
              <p className="font-display text-base">PAD Smart Access</p>
            </div>
            <p className="mt-3 text-card/75">{tx(lang, "Checkpoint tickets for Douala–Bonabéri. Not the port’s long-term access title.", "Titres de contrôle pour Douala–Bonabéri. Pas le titre d'accès de longue durée du port.")}</p>
            <p className="mt-3 text-card/90">Immeuble SIMAR, Bonanjo, Douala · BP 4020</p>
            <p className="mt-1">
              <a className="underline" href="tel:+237233420133">(+237) 233 420 133</a>
            </p>
          </div>
          <FooterCol title={tx(lang, "Access", "Accès")}>
            <FooterLink to="/access">{tx(lang, "All access types", "Tous les accès")}</FooterLink>
            <FooterLink to="/buy" search={{ service: "personal" }}>{tx(lang, "Personal access", "Accès personnel")}</FooterLink>
            <FooterLink to="/buy" search={{ service: "vehicle" }}>{tx(lang, "Vehicle access", "Accès véhicule")}</FooterLink>
            <FooterLink to="/buy" search={{ service: "parking" }}>{tx(lang, "Truck parking", "Stationnement camions")}</FooterLink>
            <FooterLink to="/buy" search={{ service: "company" }}>{tx(lang, "Company access", "Accès société")}</FooterLink>
            <FooterLink to="/tariffs">{tx(lang, "Tariffs", "Tarifs")}</FooterLink>
          </FooterCol>
          <FooterCol title={tx(lang, "Help", "Aide")}>
            <FooterLink to="/how">{tx(lang, "How it works", "Comment ça marche")}</FooterLink>
            <FooterLink to="/retrieve">{tx(lang, "Retrieve my ticket", "Retrouver mon titre")}</FooterLink>
            <FooterLink to="/verify">{tx(lang, "Check a card", "Vérifier une carte")}</FooterLink>
            <FooterLink to="/help">{tx(lang, "Questions", "Questions")}</FooterLink>
            <FooterLink to="/conditions">{tx(lang, "Conditions of the badge", "Conditions du titre")}</FooterLink>
            <FooterLink to="/recover">{tx(lang, "My money was deducted", "Mon argent a été débité")}</FooterLink>
            <FooterLink to="/legal">{tx(lang, "Privacy and terms", "Confidentialité et conditions")}</FooterLink>
            <FooterLink to="/contact">{tx(lang, "Contact", "Contact")}</FooterLink>
          </FooterCol>
          <FooterCol title={tx(lang, "The port", "Le port")}>
            <FooterA href="https://pad.cm/fr/">{tx(lang, "Port home", "Accueil du port")}</FooterA>
            <FooterA href="https://pad.cm/fr/vue-du-port/">{tx(lang, "About the port", "Le port")}</FooterA>
            <FooterA href="https://pad.cm/fr/visiter-le-port/">{tx(lang, "Visiting", "Visiter")}</FooterA>
            <FooterA href="https://pad.cm/fr/demande-de-titre-dacces-portuaire/">{tx(lang, "Long-term access title", "Titre d'accès de longue durée")}</FooterA>
            <FooterA href="https://pad.cm/fr/contact/">{tx(lang, "Port contact", "Contact du port")}</FooterA>
            <p className="pt-2 text-xs text-card/60">{tx(lang, "Published switchboard. Not a confirmed Smart Access hotline.", "Standard publié. Pas une hotline Smart Access confirmée.")}</p>
          </FooterCol>
        </div>
        <div className="mx-auto mt-8 flex max-w-7xl flex-col gap-2 border-t border-card/15 pt-4 text-xs text-card/65 sm:flex-row sm:items-center sm:justify-between">
          <p>{tx(lang, "Port Autonome de Douala · Douala Port Security (DPS). Built by eveOps Group.", "Port Autonome de Douala · Douala Port Security (DPS). Réalisé par eveOps Group.")}</p>
          <p>© {doualaToday().slice(0, 4)} PAD Smart Access</p>
        </div>
      </footer>
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-line bg-card px-1 pb-[env(safe-area-inset-bottom)] lg:hidden">
        {mobile.map((item) => {
          const active = item.exact ? path === item.to : path.startsWith(item.to);
          const Icon = item.icon;
          return (
            <Link key={item.to} to={item.to} preload="intent" className={`flex min-h-11 flex-col items-center justify-center gap-1 text-xs font-medium ${active ? "text-ocean" : "text-muted"}`}>
              <Icon className="h-5 w-5" aria-hidden />
              {tx(lang, item.en, item.fr)}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** Tracks the browser's network state so weak-signal users know what still works. */
function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold tracking-wide text-gold">{title}</p>
      <div className="mt-3 flex flex-col gap-2">{children}</div>
    </div>
  );
}

function FooterLink({ to, search, children }: { to: "/" | "/access" | "/buy" | "/tariffs" | "/how" | "/retrieve" | "/help" | "/conditions" | "/recover" | "/legal" | "/contact" | "/verify"; search?: { service: string }; children: ReactNode }) {
  return (
    <Link to={to} search={search} className="text-card/85 hover:text-card hover:underline">
      {children}
    </Link>
  );
}

function FooterA({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="text-card/85 underline-offset-2 hover:text-card hover:underline" href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

function LangSwitch({ lang, setLang, compact = false }: { lang: "en" | "fr"; setLang: (l: "en" | "fr") => void; compact?: boolean }) {
  return (
    <div className={`inline-flex rounded-md border border-line p-0.5 text-xs font-semibold ${compact ? "" : ""}`}>
      <button type="button" className={`min-h-11 rounded-sm px-2 ${lang === "en" ? "bg-navy text-card" : "text-navy"}`} onClick={() => setLang("en")}>EN</button>
      <button type="button" className={`min-h-11 rounded-sm px-2 ${lang === "fr" ? "bg-navy text-card" : "text-navy"}`} onClick={() => setLang("fr")}>FR</button>
    </div>
  );
}

export function Page({ title, lede, children }: { title: string; lede?: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:py-8">
      <h1 className="font-display text-2xl text-navy">{title}</h1>
      {lede ? <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted sm:text-base">{lede}</p> : null}
      <div className="mt-6">{children}</div>
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-card border border-line bg-card p-4 shadow-quiet ${className}`}>{children}</section>;
}
