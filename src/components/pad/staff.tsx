import { Link, useRouteContext } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import {
  Activity, AlertTriangle, Building2, CreditCard, Eye, LayoutDashboard, LifeBuoy,
  MapPin, PanelLeft, PenLine, Receipt, ScrollText, Store, Ticket, Truck, Undo2, Users, Wallet,
  type LucideIcon,
} from "lucide-react";
import { QueryDevtools } from "@/components/pad/query-devtools";
import { tx, useLang } from "@/components/pad/lang";
import { can } from "@/lib/pad/domain";
import { claimSuper, confirmMfa, enrollMfa, getPublicConfig, myAccess } from "@/lib/pad/api";
import { RedirectToSignIn, UserButton } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { staffLoginHref } from "@/lib/pad/staff-gate";
import type { StaffGate } from "@/lib/pad/staff-session";

type Access = Awaited<ReturnType<typeof myAccess>>;

const nav: { to: string; perm: string; en: string; fr: string; icon: LucideIcon }[] = [
  { to: "/admin", perm: "dashboard", en: "Overview", fr: "Tableau de bord", icon: LayoutDashboard },
  { to: "/admin/tickets", perm: "tickets", en: "Tickets", fr: "Titres", icon: Ticket },
  { to: "/admin/tariffs", perm: "tariffs", en: "Tariffs", fr: "Tarifs", icon: Receipt },
  { to: "/admin/parking", perm: "parking", en: "Parking", fr: "Stationnement", icon: Truck },
  { to: "/admin/finance", perm: "finance", en: "Finance", fr: "Finance", icon: Wallet },
  { to: "/admin/payments", perm: "payments", en: "Payments", fr: "Paiements", icon: CreditCard },
  { to: "/admin/refunds", perm: "refunds", en: "Refunds", fr: "Remboursements", icon: Undo2 },
  { to: "/admin/companies", perm: "companies", en: "Companies", fr: "Sociétés", icon: Building2 },
  { to: "/admin/checkpoints", perm: "checkpoints", en: "Checkpoints", fr: "Postes", icon: MapPin },
  { to: "/checkpoint", perm: "security", en: "Checkpoint", fr: "Poste", icon: MapPin },
  { to: "/supervisor", perm: "supervisor", en: "Supervision", fr: "Supervision", icon: Eye },
  { to: "/counter", perm: "counter", en: "Counter", fr: "Guichet", icon: Store },
  { to: "/company", perm: "company", en: "Company", fr: "Société", icon: Building2 },
  { to: "/admin/support", perm: "support", en: "Support", fr: "Assistance", icon: LifeBuoy },
  { to: "/admin/incidents", perm: "incidents", en: "Incidents", fr: "Incidents", icon: AlertTriangle },
  { to: "/admin/staff", perm: "staff", en: "Staff", fr: "Personnel", icon: Users },
  { to: "/admin/signature", perm: "settings", en: "Card signature", fr: "Signature carte", icon: PenLine },
  { to: "/admin/audit", perm: "audit", en: "Audit", fr: "Audit", icon: ScrollText },
  { to: "/admin/health", perm: "health", en: "Health", fr: "Santé", icon: Activity },
];

const groups = [
  { en: "Command", fr: "Pilotage", items: ["/admin"] },
  { en: "Access", fr: "Accès", items: ["/admin/tickets", "/admin/tariffs", "/admin/parking", "/admin/checkpoints", "/checkpoint", "/supervisor"] },
  { en: "Money", fr: "Finance", items: ["/admin/finance", "/admin/payments", "/admin/refunds", "/admin/companies"] },
  { en: "People", fr: "Équipe", items: ["/counter", "/company", "/admin/support", "/admin/incidents", "/admin/staff"] },
  { en: "System", fr: "Système", items: ["/admin/signature", "/admin/audit", "/admin/health"] },
];

export function StaffFrame({ perm, children }: { perm: string; children: ReactNode }) {
  const { lang } = useLang();
  const ctx = useRouteContext({ strict: false }) as { staffGate?: StaffGate };
  const ssrGate = ctx.staffGate;
  const { user: hookUser, isPending } = useCurrentUserState();
  const user = hookUser ?? (ssrGate?.user ? { id: ssrGate.user.id, displayName: ssrGate.user.displayName, primaryEmail: ssrGate.user.email, profileImageUrl: null, isDevFallback: false } : null);
  const [access, setAccess] = useState<Access | null>(ssrGate?.access ?? null);
  const [error, setError] = useState("");
  const [timedOut, setTimedOut] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const reload = () => {
    myAccess().then(setAccess).catch((e: Error) => setError(e.message));
  };
  useEffect(() => {
    if (ssrGate?.access) return;
    if (!user) return;
    reload();
  }, [user?.id]);
  useEffect(() => {
    if (access || error || !isPending) return;
    const t = window.setTimeout(() => setTimedOut(true), 8000);
    return () => window.clearTimeout(t);
  }, [access, error, isPending]);

  if (isPending && !user && !ssrGate && !timedOut) {
    return <p className="p-6 text-muted">{tx(lang, "Checking staff session…", "Vérification de la session…")}</p>;
  }
  if (timedOut && !user && !access) {
    return (
      <div className="p-6" data-testid="session-timeout">
        <p className="text-danger">{tx(lang, "The session check did not finish in time. Check your connection and try again.", "La vérification de la session n'a pas abouti à temps. Vérifiez la connexion et réessayez.")}</p>
        <button type="button" className="mt-3 rounded-md bg-navy px-4 py-2 font-semibold text-card" onClick={() => { setTimedOut(false); window.location.reload(); }}>
          {tx(lang, "Retry", "Réessayer")}
        </button>
      </div>
    );
  }
  if (!user) {
    const here = typeof window === "undefined" ? "" : window.location.pathname + window.location.search;
    const href = staffLoginHref(here);
    return <RedirectToSignIn to={href || undefined} />;
  }
  if (error) return <p className="p-6 text-danger">{error}</p>;
  if (user && !access && !error) {
    return <p className="p-6 text-muted">{tx(lang, "Checking staff session…", "Vérification de la session…")}</p>;
  }
  if (!access?.profile) {
    if (access?.superExists) {
      return (
        <div className="mx-auto max-w-md p-6" data-testid="not-staff">
          <h1 className="font-display text-2xl font-bold text-navy">{tx(lang, "This account is not staff", "Ce compte n'est pas un compte agent")}</h1>
          <p className="mt-2 text-sm text-muted">{tx(lang, "An administrator must add you from Admin › Staff. There is no self-service staff sign-up.", "Un administrateur doit vous ajouter depuis Admin › Personnel. Il n'y a pas d'inscription agent en libre-service.")}</p>
        </div>
      );
    }
    return <Bootstrap name={access?.user?.name ?? ""} onDone={reload} />;
  }
  if (!access.profile.mfaConfirmed) return <Mfa onDone={reload} />;
  if (!can(access.profile.role, perm)) {
    return (
      <p className="p-6">
        {tx(lang, "Your role cannot open this desk.", "Votre rôle ne peut pas ouvrir ce poste.")}{" "}
        <Link to="/admin" className="text-ocean">{tx(lang, "Back", "Retour")}</Link>
      </p>
    );
  }
  return (
    <div className={collapsed ? "pad-admin is-collapsed" : "pad-admin"}>
      <aside className="pad-side">
        <div className="pad-brand">
          <img src="/brand/pad-logo.png" alt="" />
          <div>
            <p>PAD Smart Access</p>
            <strong>{access.profile.fullName}</strong>
            <span>{access.profile.role.replaceAll("_", " ")}</span>
          </div>
          <button type="button" className="pad-collapse" aria-expanded={!collapsed} aria-label={tx(lang, "Collapse menu", "Réduire le menu")} onClick={() => setCollapsed((v) => !v)}>
            <PanelLeft size={16} strokeWidth={1.75} />
          </button>
        </div>
        <nav>
          {groups.map((group) => {
            const items = group.items
              .map((to) => nav.find((n) => n.to === to))
              .filter((n): n is (typeof nav)[number] => Boolean(n && can(access.profile?.role, n.perm)));
            if (!items.length) return null;
            return (
              <div key={group.en}>
                <p className="pad-group">{tx(lang, group.en, group.fr)}</p>
                {items.map((n) => {
                  const Icon = n.icon;
                  return (
                    <Link key={n.to} to={n.to} activeOptions={{ exact: n.to === "/admin" }}>
                      <Icon size={16} strokeWidth={1.75} />
                      <span>{tx(lang, n.en, n.fr)}</span>
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
        <div className="pad-user"><UserButton /></div>
      </aside>
      <main className="pad-main">
        <header className="pad-top">
          <p>{tx(lang, "Operations desk", "Poste d'exploitation")}</p>
          <strong>{access.profile.checkpointName ?? tx(lang, "All checkpoints", "Tous les postes")}</strong>
        </header>
        <div className="pad-stage">{children}</div>
        <QueryDevtools />
      </main>
    </div>
  );
}

function Bootstrap({ name, onDone }: { name: string; onDone: () => void }) {
  const { lang } = useLang();
  const [fullName, setFullName] = useState(name);
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    getPublicConfig().then((c) => setNeedsCode(Boolean((c as { bootstrapCodeRequired?: boolean }).bootstrapCodeRequired))).catch(() => undefined);
  }, []);
  return (
    <form
      className="mx-auto max-w-md space-y-3 p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        const res = await claimSuper({ data: { fullName, code } });
        if (!res.ok) setError(res.error);
        else onDone();
      }}
    >
      <h1 className="font-display text-2xl font-bold text-navy">{tx(lang, "Staff enrolment", "Enrôlement agent")}</h1>
      <p className="text-sm text-muted">
        {tx(
          lang,
          "This is the one-time owner set-up. You need the set-up code. After this, new staff are added only from Admin › Staff.",
          "Ceci est l'installation unique du propriétaire. Le code d'installation est requis. Ensuite, le personnel est ajouté uniquement depuis Admin › Personnel.",
        )}
      </p>
      <input className="w-full rounded-md border border-line px-3 py-3" value={fullName} onChange={(e) => setFullName(e.target.value)} />
      {needsCode ? (
        <input
          className="w-full rounded-md border border-line px-3 py-3 font-mono"
          type="password"
          autoComplete="one-time-code"
          placeholder={tx(lang, "Set-up code from the system owner", "Code d'installation du propriétaire")}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      ) : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <button className="w-full rounded-md bg-navy py-3 font-semibold text-card" type="submit">
        {tx(lang, "Claim super administrator", "Revendiquer le super administrateur")}
      </button>
    </form>
  );
}

function Mfa({ onDone }: { onDone: () => void }) {
  const { lang } = useLang();
  const [info, setInfo] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    enrollMfa().then((r) => {
      if (r.ok) setInfo({ secret: r.secret, qr: r.qr });
      else setError(r.error);
    }).catch((e: Error) => setError(e.message));
  }, []);
  return (
    <form
      className="mx-auto max-w-md space-y-3 p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        const res = await confirmMfa({ data: { code } });
        if (!res.ok) setError(res.error);
        else onDone();
      }}
    >
      <h1 className="font-display text-2xl font-bold text-navy">{tx(lang, "Set up MFA", "Configurer le MFA")}</h1>
      <p className="text-sm text-muted">{tx(lang, "Add this key to an authenticator app, then enter the 6-digit code.", "Ajoutez cette clé à une application d'authentification, puis saisissez le code à 6 chiffres.")}</p>
      {info ? (
        <>
          <img src={info.qr} alt="" className="h-40 w-40" />
          <p className="break-all rounded-md bg-cloud p-2 font-mono text-sm">{info.secret}</p>
        </>
      ) : null}
      <input className="w-full rounded-md border border-line px-3 py-3 tracking-widest" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} />
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <button className="w-full rounded-md bg-ocean py-3 font-semibold text-card" type="submit">{tx(lang, "Confirm", "Confirmer")}</button>
    </form>
  );
}
