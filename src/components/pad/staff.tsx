import { Link, useRouteContext } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { tx, useLang } from "@/components/pad/lang";
import { can } from "@/lib/pad/domain";
import { claimSuper, confirmMfa, enrollMfa, getPublicConfig, myAccess } from "@/lib/pad/api";
import { RedirectToSignIn, UserButton } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { staffLoginHref } from "@/lib/pad/staff-gate";
import type { StaffGate } from "@/lib/pad/staff-session";

type Access = Awaited<ReturnType<typeof myAccess>>;

const nav = [
  { to: "/admin", perm: "dashboard", en: "Overview", fr: "Tableau de bord" },
  { to: "/admin/tickets", perm: "tickets", en: "Tickets", fr: "Titres" },
  { to: "/admin/tariffs", perm: "tariffs", en: "Tariffs", fr: "Tarifs" },
  { to: "/admin/parking", perm: "parking", en: "Parking", fr: "Stationnement" },
  { to: "/admin/finance", perm: "finance", en: "Finance", fr: "Finance" },
  { to: "/admin/payments", perm: "payments", en: "Payments", fr: "Paiements" },
  { to: "/admin/refunds", perm: "refunds", en: "Refunds", fr: "Remboursements" },
  { to: "/admin/companies", perm: "companies", en: "Companies", fr: "Sociétés" },
  { to: "/admin/checkpoints", perm: "checkpoints", en: "Checkpoints", fr: "Postes" },
  { to: "/checkpoint", perm: "security", en: "Checkpoint", fr: "Poste" },
  { to: "/supervisor", perm: "supervisor", en: "Supervision", fr: "Supervision" },
  { to: "/counter", perm: "counter", en: "Counter", fr: "Guichet" },
  { to: "/company", perm: "company", en: "Company", fr: "Société" },
  { to: "/admin/support", perm: "support", en: "Support", fr: "Assistance" },
  { to: "/admin/incidents", perm: "incidents", en: "Incidents", fr: "Incidents" },
  { to: "/admin/staff", perm: "staff", en: "Staff", fr: "Personnel" },
  { to: "/admin/signature", perm: "settings", en: "Card signature", fr: "Signature carte" },
  { to: "/admin/audit", perm: "audit", en: "Audit", fr: "Audit" },
  { to: "/admin/health", perm: "health", en: "Health", fr: "Santé" },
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
    <div className="min-h-screen bg-cloud text-ink md:grid md:grid-cols-[240px_1fr]">
      <aside className="border-b border-line bg-card text-navy md:min-h-screen md:border-b-0 md:border-r">
        <div className="flex items-center gap-2 border-b border-line px-4 py-4">
          <img src="/brand/pad-logo.png" alt="" className="h-9 w-9 object-contain" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-ocean">PAD SMART ACCESS</p>
            <p className="truncate text-sm font-semibold">{access.profile.fullName}</p>
            <p className="truncate text-xs text-muted">{access.profile.role}</p>
          </div>
        </div>
        <nav className="flex flex-wrap gap-1 px-2 py-2 md:block">
          {nav.filter((n) => can(access.profile?.role, n.perm)).map((n) => (
            <Link key={n.to} to={n.to} activeOptions={{ exact: n.to === "/admin" }} className="block rounded-md px-3 py-2 text-sm font-medium text-navy hover:bg-cloud data-[status=active]:bg-navy data-[status=active]:text-card">
              {tx(lang, n.en, n.fr)}
            </Link>
          ))}
        </nav>
        <div className="px-4 py-3"><UserButton /></div>
      </aside>
      <div>
        <div className="flex items-center justify-between border-b border-line bg-card px-4 py-3 text-sm">
          <span className="font-semibold text-navy">{access.profile.checkpointName ?? tx(lang, "No checkpoint assigned", "Aucun poste affecté")}</span>
          <ModePill mode={access.paymentMode} />
        </div>
        {access.paymentMode === "live" ? (
          <div role="status" className="bg-danger px-4 py-2 text-center text-sm font-bold text-card" data-testid="mode-banner">
            {tx(lang, "LIVE PAYMENTS — real money is collected through Smobilpay (MTN MoMo, Orange Money).", "PAIEMENTS RÉELS — de l'argent réel est encaissé via Smobilpay (MTN MoMo, Orange Money).")}
          </div>
        ) : access.paymentMode === "api_test" ? (
          <div role="status" className="bg-ocean px-4 py-2 text-center text-sm font-semibold text-card" data-testid="mode-banner">
            {tx(lang, "SANDBOX — payments go to the Smobilpay test platform. No real money. Tickets are marked TEST.", "SANDBOX — les paiements vont vers la plateforme de test Smobilpay. Aucun argent réel. Titres marqués TEST.")}
          </div>
        ) : (
          <div role="status" className="bg-warning px-4 py-2 text-center text-sm font-semibold text-ink" data-testid="mode-banner">
            {tx(lang, "SIMULATED PAYMENTS — no money moves. Tickets are marked SIMULATED. Turn on live payments in Payments.", "PAIEMENTS SIMULÉS — aucun argent ne circule. Titres marqués SIMULÉ. Activez les paiements réels dans Paiements.")}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

function ModePill({ mode }: { mode: string | null | undefined }) {
  const { lang } = useLang();
  if (mode === "live") return <span className="rounded-md bg-danger px-2 py-1 text-xs font-bold text-card">{tx(lang, "Live payments", "Paiements réels")}</span>;
  if (mode === "api_test") return <span className="rounded-md bg-ocean/15 px-2 py-1 text-xs font-bold text-ocean">{tx(lang, "Sandbox payments", "Paiements sandbox")}</span>;
  return <span className="rounded-md bg-warning/15 px-2 py-1 text-xs font-bold text-warning">{tx(lang, "Simulated payments", "Paiements simulés")}</span>;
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
