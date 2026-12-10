import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { PublicShell, Page, Card } from "@/components/pad/shell";
import { tx, useLang } from "@/components/pad/lang";
import { verifyCard } from "@/lib/pad/api";
import { doualaLabel } from "@/lib/pad/domain";

const QrScanner = lazy(() => import("@/components/pad/scanner").then((m) => ({ default: m.QrScanner })));

export const Route = createFileRoute("/verify")({ component: Verify });

type Result = Awaited<ReturnType<typeof verifyCard>>;

const STATES: Record<string, { en: string; fr: string; tone: string }> = {
  valid: { en: "Genuine and valid", fr: "Authentique et valable", tone: "bg-success" },
  expired: { en: "Genuine but expired", fr: "Authentique mais expiré", tone: "bg-danger" },
  used: { en: "Genuine but already used", fr: "Authentique mais déjà utilisé", tone: "bg-muted" },
  cancelled: { en: "Cancelled by the port", fr: "Annulé par le port", tone: "bg-danger" },
  not_yet: { en: "Genuine, not yet valid", fr: "Authentique, pas encore valable", tone: "bg-warning" },
};

function Verify() {
  const { lang } = useLang();
  const [code, setCode] = useState("");
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [error, setError] = useState("");

  async function check(value: string) {
    setBusy(true);
    setError("");
    setRes(null);
    try {
      setRes(await verifyCard({ data: { payload: value } }));
    } catch {
      setError(tx(lang, "The connection is too weak. Try again.", "Connexion trop faible. Réessayez."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <PublicShell>
      <Page
        title={tx(lang, "Check a card", "Vérifier une carte")}
        lede={tx(
          lang,
          "Scan the QR code on a PAD Smart Access card to see if it is genuine. Only the port can sign these codes. Entry decisions stay with the checkpoint agent.",
          "Scannez le QR d'une carte PAD Smart Access pour savoir si elle est authentique. Seul le port peut signer ces codes. La décision d'entrée reste à l'agent du poste.",
        )}
      >
        <div className="max-w-md space-y-3">
          {scan ? (
            <Suspense fallback={null}>
              <QrScanner onDetect={(text) => { setScan(false); setCode(text); check(text).catch(() => undefined); }} />
            </Suspense>
          ) : null}
          <button type="button" className="w-full rounded-md border border-navy py-3 font-semibold text-navy" onClick={() => setScan((s) => !s)}>
            {scan ? tx(lang, "Close camera", "Fermer la caméra") : tx(lang, "Scan with camera", "Scanner avec la caméra")}
          </button>
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); check(code).catch(() => undefined); }}>
            <label className="block text-sm font-medium text-navy" htmlFor="code">{tx(lang, "Or paste the scanned text", "Ou collez le texte scanné")}</label>
            <input id="code" className="w-full rounded-md border border-line px-3 py-3 font-mono text-sm" value={code} onChange={(e) => setCode(e.target.value)} placeholder="PAD2.PAD-2026-XXXX-XXXX.XXXXXXXXXX" autoComplete="off" />
            <button className="w-full rounded-md bg-ocean py-3 font-semibold text-card disabled:opacity-40" type="submit" disabled={busy || code.trim().length < 4}>
              {busy ? tx(lang, "Checking…", "Vérification…") : tx(lang, "Check", "Vérifier")}
            </button>
          </form>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          {res && !res.ok ? <p className="text-sm text-danger">{res.error}</p> : null}
          {res && res.ok && !res.authentic ? (
            <Card className="border-danger">
              <p className="rounded-md bg-danger px-3 py-2 font-semibold text-card">
                {res.reason === "forged" ? tx(lang, "FALSE CARD — the signature does not match", "CARTE FAUSSE — la signature ne correspond pas") : res.reason === "unknown" ? tx(lang, "Unknown card", "Carte inconnue") : tx(lang, "This is not a signed PAD code", "Ce n'est pas un code PAD signé")}
              </p>
              <p className="mt-2 text-sm text-muted">{tx(lang, "Do not accept it. Report it to Douala Port Security.", "Ne l'acceptez pas. Signalez-la à la sécurité du port.")}</p>
            </Card>
          ) : null}
          {res && res.ok && res.authentic && "state" in res ? (
            <Card>
              <p className={`rounded-md px-3 py-2 font-semibold text-card ${STATES[res.state ?? ""]?.tone ?? "bg-navy"}`}>{tx(lang, STATES[res.state ?? ""]?.en ?? "", STATES[res.state ?? ""]?.fr ?? "")}</p>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <div><dt className="text-muted">{tx(lang, "Ticket", "Titre")}</dt><dd className="font-mono font-semibold">{res.reference}</dd></div>
                <div><dt className="text-muted">{tx(lang, "Holder", "Titulaire")}</dt><dd className="font-semibold">{res.holder}</dd></div>
                <div><dt className="text-muted">{tx(lang, "Access", "Accès")}</dt><dd>{lang === "fr" ? res.itemFr : res.itemEn}</dd></div>
                <div><dt className="text-muted">{tx(lang, "Expires", "Expire")}</dt><dd>{doualaLabel(res.expiresAt ?? "")}</dd></div>
              </dl>
              <p className="mt-3 text-xs text-muted">{tx(lang, "Names are shortened to protect privacy. Compare the face with the ID card.", "Les noms sont abrégés pour la vie privée. Comparez le visage à la CNI.")}</p>
            </Card>
          ) : null}
        </div>
      </Page>
    </PublicShell>
  );
}
