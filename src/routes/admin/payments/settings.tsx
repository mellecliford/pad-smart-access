import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { clearSmobilpayKeys, paymentSettings, saveSmobilpayKeys, testSmobilpay } from "@/lib/pad/api";
import { tx, useLang } from "@/components/pad/lang";

export const Route = createFileRoute("/admin/payments/settings")({ component: KeysPage });

type Settings = Awaited<ReturnType<typeof paymentSettings>>;
type EnvRow = Settings["environments"][number];
type TestResult = Awaited<ReturnType<typeof testSmobilpay>>;

function KeysPage() {
  const { lang } = useLang();
  const [data, setData] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const load = () => paymentSettings().then(setData).catch((e: Error) => setError(e.message));
  useEffect(() => { load(); }, []);
  if (!data) return <p className="p-4 text-muted">{error || tx(lang, "Loading…", "Chargement…")}</p>;
  return (
    <div className="p-4">
      <Link to="/admin/payments" className="text-sm text-ocean">← {tx(lang, "Payment mode", "Mode de paiement")}</Link>
      <h1 className="mt-2 font-display text-2xl font-bold text-navy">{tx(lang, "Smobilpay API keys", "Clés API Smobilpay")}</h1>
      <p className="mt-1 max-w-3xl text-sm text-muted">
        {tx(lang,
          "Enter the public token and secret key from your Smobilpay collector account (Profile → APIs Access Details). Keys are encrypted on the server with PAD_DATA_KEY and are never shown again: only a masked token is displayed. Keys entered here take precedence over server environment variables.",
          "Saisissez le jeton public et la clé secrète de votre compte collecteur Smobilpay (Profil → APIs Access Details). Les clés sont chiffrées sur le serveur avec PAD_DATA_KEY et ne sont plus jamais affichées : seul un jeton masqué apparaît. Les clés saisies ici priment sur les variables d'environnement du serveur.")}
      </p>
      {!data.dataKeyConfigured ? <p className="mt-2 max-w-3xl rounded-md bg-danger/10 p-3 text-sm text-danger">{tx(lang, "PAD_DATA_KEY is not set on this server. Set it before storing production keys.", "PAD_DATA_KEY n'est pas défini sur ce serveur. Définissez-le avant d'enregistrer des clés de production.")}</p> : null}
      <dl className="mt-3 grid max-w-3xl grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">{tx(lang, "MTN MoMo service ID", "Service MTN MoMo")}</dt><dd className="font-mono">{data.serviceIds.mtn}</dd>
        <dt className="text-muted">{tx(lang, "Orange Money service ID", "Service Orange Money")}</dt><dd className="font-mono">{data.serviceIds.orange}</dd>
        <dt className="text-muted">{tx(lang, "Callback URL", "URL de rappel")}</dt><dd className="font-mono break-all">{data.callbackUrl ?? tx(lang, "not set (PAD_PUBLIC_URL) — status is polled instead", "non définie (PAD_PUBLIC_URL) — le statut est interrogé")}</dd>
      </dl>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {data.environments.map((env) => <EnvCard key={env.environment} env={env} canEdit={data.canSwitchLive} activeMode={data.mode} onChange={load} />)}
      </div>
    </div>
  );
}

function EnvCard({ env, canEdit, activeMode, onChange }: { env: EnvRow; canEdit: boolean; activeMode: string; onChange: () => void }) {
  const { lang } = useLang();
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const live = env.environment === "live";
  return (
    <section className={`rounded-card border-2 bg-card p-4 ${live ? "border-danger/40" : "border-ocean/40"}`} data-testid={`keys-${env.environment}`}>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-navy">{live ? tx(lang, "Live keys (real money)", "Clés réelles (argent réel)") : tx(lang, "Sandbox keys (staging)", "Clés sandbox (test)")}</h2>
        {activeMode === env.environment ? <span className="rounded-md bg-navy px-2 py-1 text-xs font-bold text-card">{tx(lang, "IN USE", "EN SERVICE")}</span> : null}
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted">{tx(lang, "Endpoint", "Point d'accès")}</dt><dd className="font-mono break-all">{env.baseUrl}</dd>
        <dt className="text-muted">{tx(lang, "Public token", "Jeton public")}</dt><dd className="font-mono" data-testid="masked-token">{env.tokenMasked ?? tx(lang, "not set", "absent")}</dd>
        <dt className="text-muted">{tx(lang, "Secret key", "Clé secrète")}</dt><dd className="font-mono">{env.secretMasked ?? tx(lang, "not set", "absente")}</dd>
        <dt className="text-muted">{tx(lang, "Source", "Origine")}</dt><dd>{env.source === "admin" ? tx(lang, "Entered in admin (encrypted)", "Saisie admin (chiffrée)") : env.source === "environment" ? tx(lang, "Server environment variables", "Variables d'environnement") : "—"}</dd>
        <dt className="text-muted">{tx(lang, "Last test", "Dernier test")}</dt>
        <dd>{env.lastTest ? <span className={env.testPassing ? "text-success" : "text-danger"}>{env.lastTest.ok ? tx(lang, "Passed", "Réussi") : tx(lang, "Failed", "Échoué")} · {new Date(env.lastTest.at).toLocaleString(lang === "fr" ? "fr-CM" : "en-GB", { timeZone: "Africa/Douala" })} WAT{env.lastTest.currentKeys ? "" : tx(lang, " (older keys)", " (anciennes clés)")}</span> : tx(lang, "never", "jamais")}</dd>
      </dl>
      <button type="button" disabled={env.source === "none" || busy} className="mt-3 rounded-md bg-ocean px-3 py-2 text-sm font-semibold text-card disabled:opacity-40" data-testid={`test-${env.environment}`}
        onClick={async () => {
          setBusy(true); setErr(""); setMsg("");
          try {
            const r = await testSmobilpay({ data: { environment: env.environment } });
            if (!r.ok) setErr(r.error); else { setTest(r); onChange(); }
          } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
        }}>{busy ? tx(lang, "Testing…", "Test…") : tx(lang, "Test connection", "Tester la connexion")}</button>
      {test && test.ok ? (
        <ul className="mt-2 space-y-1 text-sm" data-testid={`test-result-${env.environment}`}>
          {test.steps.map((s) => <li key={s.step} className={s.ok ? "text-success" : "text-danger"}>{s.ok ? "✓" : "✗"} {s.step} — <span className="text-ink">{s.detail}</span></li>)}
        </ul>
      ) : null}
      {canEdit ? (
        <form className="mt-4 space-y-2 border-t border-line pt-3" onSubmit={async (e) => {
          e.preventDefault(); setErr(""); setMsg("");
          try {
            const r = await saveSmobilpayKeys({ data: { environment: env.environment, token, secret, code } });
            if (!r.ok) setErr(r.error); else { setMsg(tx(lang, "Keys saved and encrypted. Run the connection test.", "Clés enregistrées et chiffrées. Lancez le test de connexion.")); setToken(""); setSecret(""); setCode(""); onChange(); }
          } catch (e2) { setErr((e2 as Error).message); }
        }}>
          <p className="text-sm font-semibold">{env.source === "none" ? tx(lang, "Enter keys", "Saisir les clés") : tx(lang, "Replace keys", "Remplacer les clés")}</p>
          <input className="w-full rounded-md border border-line px-3 py-2 font-mono text-sm" placeholder={tx(lang, "Public token (s3pAuth_token)", "Jeton public (s3pAuth_token)")} autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} name="token" />
          <input className="w-full rounded-md border border-line px-3 py-2 font-mono text-sm" type="password" placeholder={tx(lang, "Secret key", "Clé secrète")} autoComplete="new-password" value={secret} onChange={(e) => setSecret(e.target.value)} name="secret" />
          <input className="w-full rounded-md border border-line px-3 py-2 font-mono text-sm" inputMode="numeric" maxLength={6} placeholder={tx(lang, "Authenticator code (MFA)", "Code MFA")} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} name="code" />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={token.length < 8 || secret.length < 8 || code.length !== 6} className="rounded-md bg-navy px-3 py-2 text-sm font-semibold text-card disabled:opacity-40">{tx(lang, "Save encrypted", "Enregistrer (chiffré)")}</button>
            {env.source === "admin" ? (
              <button type="button" disabled={code.length !== 6} className="rounded-md border border-danger px-3 py-2 text-sm text-danger disabled:opacity-40" onClick={async () => {
                const r = await clearSmobilpayKeys({ data: { environment: env.environment, code } });
                if (!r.ok) setErr(r.error); else { setMsg(tx(lang, "Keys removed.", "Clés supprimées.")); setCode(""); onChange(); }
              }}>{tx(lang, "Remove keys", "Supprimer les clés")}</button>
            ) : null}
          </div>
        </form>
      ) : <p className="mt-3 text-sm text-muted">{tx(lang, "Only the owner (super-administrator) can enter or replace keys.", "Seul le propriétaire (super administrateur) peut saisir ou remplacer les clés.")}</p>}
      {err ? <p className="mt-2 text-sm text-danger" role="alert">{err}</p> : null}
      {msg ? <p className="mt-2 text-sm text-success" role="status">{msg}</p> : null}
    </section>
  );
}
