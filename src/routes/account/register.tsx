import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { PublicShell, Page, Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";
import { authClient } from "@/lib/auth/client";
import { registerPublicAccount } from "@/lib/pad/api";

export const Route = createFileRoute("/account/register")({ component: Register });

function Register() {
  const { lang } = useLang();
  const nav = useNavigate();
  const [kind, setKind] = useState<"individual" | "company">("individual");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = "w-full rounded-md border border-line px-3 py-3";
  return (
    <PublicShell>
      <Page title={tx(lang, "Create an account", "Créer un compte")} lede={tx(lang, "Optional. You can still buy a ticket as a guest.", "Facultatif. Vous pouvez encore acheter un titre sans compte.")}>
        <Card>
          <form className="space-y-3" data-testid="account-register" onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true); setError("");
            try {
              if (!email.includes("@") && phone.trim().length < 8) {
                setError(tx(lang, "Enter an email or a telephone number.", "Saisissez un e-mail ou un numéro de téléphone."));
                setBusy(false); return;
              }
              const mail = email.includes("@") ? email : `p${phone.replace(/\D/g, "").slice(-9)}@users.pad-smart-access.cm`;
              const res = await authClient.signUp.email({ email: mail, password, name: name || companyName || "PAD user", callbackURL: "/account" });
              if (res.error) { setError(res.error.message ?? "Unable to create the account."); setBusy(false); return; }
              const acc = await registerPublicAccount({ data: { kind, phone: phone || undefined, companyName: kind === "company" ? companyName : undefined } });
              if (!acc.ok) { setError(acc.error); setBusy(false); return; }
              await nav({ to: kind === "company" ? "/account/company" : "/account" });
            } catch (err) {
              setError(err instanceof Error ? err.message : "Error");
            } finally { setBusy(false); }
          }}>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={`rounded-card border p-3 text-left ${kind === "individual" ? "border-ocean bg-ocean/10" : "border-line"}`} onClick={() => setKind("individual")}>
                <span className="block font-semibold">{tx(lang, "Individual", "Particulier")}</span>
                <span className="text-xs text-muted">{tx(lang, "See and renew your tickets.", "Voir et renouveler vos titres.")}</span>
              </button>
              <button type="button" className={`rounded-card border p-3 text-left ${kind === "company" ? "border-ocean bg-ocean/10" : "border-line"}`} onClick={() => setKind("company")}>
                <span className="block font-semibold">{tx(lang, "Company", "Société")}</span>
                <span className="text-xs text-muted">{tx(lang, "Bulk purchase after staff approval.", "Achat groupé après approbation.")}</span>
              </button>
            </div>
            <input className={input} placeholder={tx(lang, "Full name", "Nom complet")} value={name} onChange={(e) => setName(e.target.value)} />
            {kind === "company" ? <input className={input} placeholder={tx(lang, "Company name", "Nom de la société")} value={companyName} onChange={(e) => setCompanyName(e.target.value)} /> : null}
            <input className={input} type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input className={input} inputMode="tel" placeholder={tx(lang, "Telephone", "Téléphone")} value={phone} onChange={(e) => setPhone(e.target.value)} />
            <input className={input} type="password" autoComplete="new-password" placeholder={tx(lang, "Password (8+ characters)", "Mot de passe (8 caractères ou plus)")} value={password} onChange={(e) => setPassword(e.target.value)} />
            {error ? <p className="text-sm text-danger">{error}</p> : null}
            <button className="w-full rounded-md bg-navy py-3 font-semibold text-card disabled:opacity-50" disabled={busy} type="submit">{tx(lang, "Create account", "Créer le compte")}</button>
          </form>
          <p className="mt-3 text-sm"><Link to="/account/login" className="font-semibold text-ocean">{tx(lang, "I already have an account", "J'ai déjà un compte")}</Link></p>
        </Card>
      </Page>
    </PublicShell>
  );
}
