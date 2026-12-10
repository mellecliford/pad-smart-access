import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { PublicShell, Page, Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";
import { authClient } from "@/lib/auth/client";
import { resolveLoginEmail } from "@/lib/pad/api";

export const Route = createFileRoute("/account/login")({ component: AccountLogin });

function AccountLogin() {
  const { lang } = useLang();
  const nav = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <PublicShell>
      <Page title={tx(lang, "Sign in", "Connexion")} lede={tx(lang, "Use your email or your telephone number. Guest purchase without an account still works.", "Utilisez votre e-mail ou votre numéro de téléphone. L'achat sans compte reste possible.")}>
        <Card>
          <form className="space-y-2" data-testid="account-login" onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true); setError("");
            try {
              const resolved = await resolveLoginEmail({ data: { identifier } });
              const email = resolved.email || identifier;
              const res = await authClient.signIn.email({ email, password, callbackURL: "/account" });
              if (res.error) setError(res.error.message ?? tx(lang, "Incorrect email, telephone or password.", "E-mail, téléphone ou mot de passe incorrect."));
              else await nav({ to: "/account" });
            } catch (err) {
              setError(err instanceof Error ? err.message : "Error");
            } finally { setBusy(false); }
          }}>
            <input className="w-full rounded-md border border-line px-3 py-3" autoComplete="username" placeholder={tx(lang, "Email or telephone", "E-mail ou téléphone")} value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
            <input className="w-full rounded-md border border-line px-3 py-3" type="password" autoComplete="current-password" placeholder={tx(lang, "Password", "Mot de passe")} value={password} onChange={(e) => setPassword(e.target.value)} />
            {error ? <p className="text-sm text-danger">{error}</p> : null}
            <button className="w-full rounded-md bg-navy py-3 font-semibold text-card disabled:opacity-50" disabled={busy} type="submit">{tx(lang, "Sign in", "Se connecter")}</button>
          </form>
          <p className="mt-3 text-sm"><Link to="/account/register" className="font-semibold text-ocean">{tx(lang, "Create an account", "Créer un compte")}</Link></p>
        </Card>
      </Page>
    </PublicShell>
  );
}
