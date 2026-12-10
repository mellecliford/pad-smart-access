import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { paymentSettings, reconcilePayments, setPaymentMode } from "@/lib/pad/api";
import { tx, useLang } from "@/components/pad/lang";

export const Route = createFileRoute("/admin/payments/")({ component: Payments });

type Mode = "simulation" | "api_test" | "live";
type Settings = Awaited<ReturnType<typeof paymentSettings>>;

const MODE_INFO: Record<Mode, { en: string; fr: string; tone: string; descEn: string; descFr: string }> = {
  simulation: {
    en: "Simulated", fr: "Simulé", tone: "border-warning bg-warning/10 text-warning",
    descEn: "No provider call. For development and training. Tickets are watermarked SIMULATED.",
    descFr: "Aucun appel au fournisseur. Pour le développement et la formation. Titres marqués SIMULÉ.",
  },
  api_test: {
    en: "Sandbox", fr: "Sandbox", tone: "border-ocean bg-ocean/10 text-ocean",
    descEn: "Real Smobilpay API calls against the Maviance staging platform. No real money. Tickets are watermarked TEST.",
    descFr: "Vrais appels à l'API Smobilpay sur la plateforme de test Maviance. Aucun argent réel. Titres marqués TEST.",
  },
  live: {
    en: "Live", fr: "Réel", tone: "border-danger bg-danger/10 text-danger",
    descEn: "Real money through Smobilpay (MTN MoMo, Orange Money). Only tickets paid in live mode open the gate.",
    descFr: "Argent réel via Smobilpay (MTN MoMo, Orange Money). Seuls les titres payés en mode réel ouvrent la barrière.",
  },
};

function Payments() {
  const { lang } = useLang();
  const [data, setData] = useState<Settings | null>(null);
  const [target, setTarget] = useState<Mode | null>(null);
  const [code, setCode] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => paymentSettings().then(setData).catch((e: Error) => setError(e.message));
  useEffect(() => { load(); }, []);
  if (!data) return <p className="p-4 text-muted">{error || tx(lang, "Loading…", "Chargement…")}</p>;
  const env = (m: Mode) => data.environments.find((e) => e.environment === m);
  const ready = (m: Mode) => m === "simulation" || Boolean(env(m)?.testPassing);
  const liveReady = data.liveChecklist.every((c) => c.ok);
  const count = (m: Mode) => data.counts.filter((c) => c.environment === m).reduce((a, c) => a + c.n, 0);
  return (
    <div className="p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-navy">{tx(lang, "Payment mode", "Mode de paiement")}</h1>
          <p className="mt-1 text-sm text-muted">{tx(lang, "Mobile-money payments are collected through Smobilpay (Maviance S3P API).", "Les paiements mobile money sont encaissés via Smobilpay (API S3P de Maviance).")}</p>
        </div>
        <div className="flex gap-2">
          <Link to="/admin/payments/settings" className="rounded-md bg-navy px-3 py-2 text-sm font-semibold text-card">{tx(lang, "Smobilpay API keys", "Clés API Smobilpay")}</Link>
          <Link to="/admin/payments/simulation" className="rounded-md border border-navy px-3 py-2 text-sm font-semibold text-navy">{tx(lang, "Simulated provider", "Fournisseur simulé")}</Link>
        </div>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3" data-testid="mode-cards">
        {(["simulation", "api_test", "live"] as Mode[]).map((m) => {
          const info = MODE_INFO[m];
          const active = data.mode === m;
          return (
            <article key={m} className={`rounded-card border-2 bg-card p-4 ${active ? info.tone.split(" ")[0] : "border-line"}`}>
              <div className="flex items-center justify-between">
                <p className={`inline-block rounded-md border px-2 py-1 text-xs font-bold ${info.tone}`}>{tx(lang, info.en, info.fr)}</p>
                {active ? <span className="text-xs font-bold text-navy">● {tx(lang, "ACTIVE", "ACTIF")}</span> : null}
              </div>
              <p className="mt-2 text-sm">{tx(lang, info.descEn, info.descFr)}</p>
              <p className="mt-2 text-xs text-muted">{tx(lang, "Payments recorded", "Paiements enregistrés")}: {count(m)}</p>
              {m !== "simulation" ? (
                <p className="mt-1 text-xs">
                  {tx(lang, "Keys", "Clés")}: <strong>{env(m)?.source === "none" ? tx(lang, "not set", "absentes") : `${env(m)?.tokenMasked} (${env(m)?.source})`}</strong>
                  {" · "}{tx(lang, "Test", "Test")}: <strong className={env(m)?.testPassing ? "text-success" : "text-danger"}>{env(m)?.testPassing ? tx(lang, "passing", "réussi") : tx(lang, "not passed", "non réussi")}</strong>
                </p>
              ) : null}
              {!active ? (
                <button type="button" disabled={!ready(m) || (m === "live" && !data.canSwitchLive) || (data.mode === "live" && !data.canSwitchLive)}
                  className="mt-3 rounded-md bg-navy px-3 py-2 text-sm font-semibold text-card disabled:opacity-40"
                  onClick={() => { setTarget(m); setError(""); setNotice(""); setCode(""); setConfirm(""); }}>
                  {m === "live" ? tx(lang, "Turn on live payments…", "Activer les paiements réels…") : tx(lang, `Switch to ${info.en}`, `Passer en ${info.fr}`)}
                </button>
              ) : null}
            </article>
          );
        })}
      </div>

      <section className="mt-5 max-w-2xl rounded-card border border-line bg-card p-4" data-testid="live-checklist">
        <h2 className="font-semibold text-navy">{tx(lang, "Before turning on live payments", "Avant d'activer les paiements réels")}</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {data.liveChecklist.map((c) => (
            <li key={c.id} className="flex gap-2"><span className={c.ok ? "text-success" : "text-danger"}>{c.ok ? "✓" : "✗"}</span>{c.label}</li>
          ))}
          <li className="flex gap-2 text-muted"><span>•</span>{tx(lang, "A fresh MFA code and typing the confirmation phrase are required at the switch.", "Un code MFA récent et la phrase de confirmation sont exigés au moment du basculement.")}</li>
        </ul>
        {!data.canSwitchLive ? <p className="mt-2 text-sm text-danger">{tx(lang, "Only the owner (super-administrator) can turn live payments on or off.", "Seul le propriétaire (super administrateur) peut activer ou désactiver les paiements réels.")}</p> : null}
      </section>

      {target ? (
        <form className={`mt-5 max-w-lg space-y-3 rounded-card border-2 bg-card p-4 ${target === "live" ? "border-danger" : "border-navy"}`} data-testid="mode-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true); setError("");
            try {
              const res = await setPaymentMode({ data: { mode: target, code, confirm: target === "live" ? confirm : undefined } });
              if (!res.ok) setError(res.error);
              else { setNotice(tx(lang, `Payment mode is now ${MODE_INFO[res.mode as Mode].en}.`, `Le mode de paiement est maintenant ${MODE_INFO[res.mode as Mode].fr}.`)); setTarget(null); await load(); setTimeout(() => window.location.reload(), 600); }
            } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
          }}>
          <h2 className="font-semibold text-navy">{tx(lang, `Switch to ${MODE_INFO[target].en}`, `Passer en ${MODE_INFO[target].fr}`)}</h2>
          {target === "live" ? (
            <>
              <p className="text-sm text-danger">{tx(lang, "From now on every purchase collects real money from the buyer's MTN MoMo or Orange Money wallet. Simulated and sandbox tickets will be refused at the gate.", "Désormais chaque achat débite réellement le portefeuille MTN MoMo ou Orange Money de l'acheteur. Les titres simulés et sandbox seront refusés à la barrière.")}</p>
              {!liveReady ? <p className="text-sm text-danger">{tx(lang, "The checklist above is not complete.", "La liste de contrôle n'est pas complète.")}</p> : null}
              <label className="block text-sm">{tx(lang, `Type ${data.confirmPhrase} to confirm`, `Tapez ${data.confirmPhrase} pour confirmer`)}
                <input className="mt-1 w-full rounded-md border border-line px-3 py-3 font-mono" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" name="confirm" />
              </label>
            </>
          ) : null}
          <label className="block text-sm">{tx(lang, "Authenticator code (MFA)", "Code de l'authentificateur (MFA)")}
            <input className="mt-1 w-full rounded-md border border-line px-3 py-3 font-mono" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} name="code" />
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={busy || code.length !== 6 || (target === "live" && confirm.trim().toUpperCase() !== data.confirmPhrase)} className={`rounded-md px-4 py-3 font-semibold text-card disabled:opacity-40 ${target === "live" ? "bg-danger" : "bg-navy"}`}>
              {target === "live" ? tx(lang, "Turn on live payments", "Activer les paiements réels") : tx(lang, "Confirm switch", "Confirmer")}
            </button>
            <button type="button" className="rounded-md border border-line px-4 py-3" onClick={() => setTarget(null)}>{tx(lang, "Cancel", "Annuler")}</button>
          </div>
        </form>
      ) : null}
      {error ? <p className="mt-3 text-sm text-danger" role="alert">{error}</p> : null}
      {notice ? <p className="mt-3 text-sm text-success" role="status">{notice}</p> : null}

      {data.mode !== "simulation" ? (
        <section className="mt-5 max-w-2xl rounded-card border border-line bg-card p-4">
          <h2 className="font-semibold text-navy">{tx(lang, "Reconcile open payments", "Rapprocher les paiements ouverts")}</h2>
          <p className="mt-1 text-sm text-muted">{tx(lang, "Ask Smobilpay for the status of every payment still pending in the last 24 hours. Tickets are issued only for confirmed payments.", "Demande à Smobilpay le statut de chaque paiement encore en attente sur 24 h. Les titres ne sont émis que pour les paiements confirmés.")}</p>
          <button type="button" className="mt-2 rounded-md border border-navy px-3 py-2 text-sm" onClick={async () => {
            const r = await reconcilePayments();
            setNotice(tx(lang, `Checked ${r.checked}, changed ${r.changed}.`, `Vérifiés ${r.checked}, modifiés ${r.changed}.`));
          }}>{tx(lang, "Reconcile now", "Rapprocher maintenant")}</button>
        </section>
      ) : null}
    </div>
  );
}
