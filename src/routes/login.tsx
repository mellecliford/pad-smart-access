import { Link, createFileRoute } from "@tanstack/react-router";
import { enforceStaffDesk } from "@/lib/pad/staff-gate";
import { currentStaffPrefix } from "@/lib/pad/staff-desk";
import { useEffect, useState } from "react";
import { Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";
import { authClient, authEnabled } from "@/lib/auth/client";
import { claimSuper, staffSetupNeeded } from "@/lib/pad/api";

export const Route = createFileRoute("/login")({
  validateSearch: (raw: Record<string, unknown>): { next?: string } => { const next = safeNext(raw.next); return next ? { next } : {}; },
  beforeLoad: () => { enforceStaffDesk(); },
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: Login,
});

/** Only same-site paths: "/counter?step=2" yes, "//evil.example" or "https://…" no. */
function safeNext(v: unknown): string | undefined {
  if (typeof v !== "string" || !v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\") || v.length > 300) return undefined;
  return v;
}

function Login() {
  const { lang } = useLang();
  const { next } = Route.useSearch();
  const dest = next ?? `${currentStaffPrefix() ?? ""}/admin`;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(false);
  const [setupName, setSetupName] = useState("");
  const [setupEmail, setSetupEmail] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [setupError, setSetupError] = useState("");
  const [setupBusy, setSetupBusy] = useState(false);
  useEffect(() => {
    staffSetupNeeded().then((r) => setSetup(Boolean(r.needed))).catch(() => setSetup(false));
  }, []);
  const input = "w-full rounded-md border border-line px-3 py-3";
  return (
    <div className="grid min-h-screen bg-cloud lg:grid-cols-2">
      <div className="relative hidden bg-navy lg:block">
        <img src="/brand/quay.jpg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" width="721" height="529" />
        <div className="absolute inset-0 bg-navy/55" />
        <div className="relative flex h-full flex-col justify-end p-8 text-card">
          <img src="/brand/pad-logo.png" alt="" className="mb-4 h-14 w-14 bg-card object-contain" />
          <p className="font-display text-2xl font-bold">PAD Smart Access</p>
          <p className="mt-2 max-w-sm text-sm text-cloud/90">{tx(lang, "Staff access for checkpoints, finance and administration.", "Accès agents pour les postes, la finance et l'administration.")}</p>
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-md flex-col justify-center px-4 py-8">
        <img src="/brand/pad-logo.png" alt="" className="mb-4 h-12 w-12 object-contain lg:hidden" />
        <h1 className="font-display text-2xl font-bold text-navy">{tx(lang, "Staff login", "Accès agents")}</h1>
        <p className="mt-2 text-sm text-muted">{tx(lang, "New staff accounts are created by an administrator in Admin › Staff. Customers register separately under My account.", "Les nouveaux comptes agents sont créés par un administrateur dans Admin › Personnel. Les usagers s'inscrivent à part, sous Mon compte.")}</p>
        <Card className="mt-4">
          {authEnabled ? (
            <form className="space-y-2" data-testid="staff-login-form" onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              const res = await authClient.signIn.email({ email, password, callbackURL: dest });
              if (res.error) setError(res.error.message ?? tx(lang, "Unable to sign in.", "Impossible de se connecter."));
              else window.location.assign(dest);
              setBusy(false);
            }}>
              <input className={input} type="email" autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <div className="relative">
                <input className={`${input} pr-16`} type={show ? "text" : "password"} autoComplete="current-password" placeholder={tx(lang, "Password", "Mot de passe")} value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 px-2 text-xs font-semibold text-ocean" onClick={() => setShow((v) => !v)}>{show ? tx(lang, "Hide", "Masquer") : tx(lang, "Show", "Voir")}</button>
              </div>
              {error ? <p className="text-sm text-danger">{error}</p> : null}
              <button className="w-full rounded-md bg-navy py-3 font-semibold text-card disabled:opacity-40" type="submit" disabled={busy} data-testid="staff-sign-in">
                {busy ? tx(lang, "Please wait…", "Veuillez patienter…") : tx(lang, "Sign in", "Se connecter")}
              </button>
            </form>
          ) : <p>{tx(lang, "Sign-in is disabled.", "Connexion désactivée.")}</p>}
        </Card>
        {setup ? (
          <Card className="mt-4" data-testid="owner-setup">
            <h2 className="font-semibold text-navy">{tx(lang, "First-time owner set-up", "Installation du propriétaire")}</h2>
            <p className="mt-1 text-sm text-muted">{tx(lang, "Only for the first super-administrator, and only with the set-up code. This is not a public sign-up.", "Uniquement pour le premier super administrateur, avec le code d'installation. Ce n'est pas une inscription publique.")}</p>
            <form className="mt-3 space-y-2" onSubmit={async (e) => {
              e.preventDefault();
              setSetupBusy(true);
              setSetupError("");
              const created = await authClient.signUp.email({ email: setupEmail, password: setupPassword, name: setupName, callbackURL: dest });
              if (created.error) {
                setSetupError(created.error.message ?? "Unable to create the owner account.");
                setSetupBusy(false);
                return;
              }
              const claim = await claimSuper({ data: { fullName: setupName, code: setupCode } });
              if (!claim.ok) {
                setSetupError(claim.error);
                setSetupBusy(false);
                return;
              }
              window.location.assign(dest);
              setSetupBusy(false);
            }}>
              <input className={input} placeholder={tx(lang, "Full name", "Nom complet")} value={setupName} onChange={(e) => setSetupName(e.target.value)} />
              <input className={input} type="email" autoComplete="off" placeholder="Email" value={setupEmail} onChange={(e) => setSetupEmail(e.target.value)} />
              <input className={input} type="password" autoComplete="new-password" placeholder={tx(lang, "Password (8+ characters)", "Mot de passe (8 caractères ou plus)")} value={setupPassword} onChange={(e) => setSetupPassword(e.target.value)} />
              <input className={`${input} font-mono`} type="password" autoComplete="one-time-code" placeholder={tx(lang, "Set-up code", "Code d'installation")} value={setupCode} onChange={(e) => setSetupCode(e.target.value)} />
              {setupError ? <p className="text-sm text-danger">{setupError}</p> : null}
              <button className="w-full rounded-md border border-navy py-3 font-semibold text-navy disabled:opacity-40" type="submit" disabled={setupBusy}>
                {setupBusy ? tx(lang, "Please wait…", "Veuillez patienter…") : tx(lang, "Complete owner set-up", "Terminer l'installation")}
              </button>
            </form>
          </Card>
        ) : null}
        <Link to="/" className="mt-4 text-sm font-semibold text-ocean">{tx(lang, "Back to tickets", "Retour aux titres")}</Link>
      </div>
    </div>
  );
}
