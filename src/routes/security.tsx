import { createFileRoute } from "@tanstack/react-router";
import { staffPageBeforeLoad } from "@/lib/pad/staff-gate";
import { lazy, Suspense, useState } from "react";
import { QrCode, Keyboard, LogIn, LogOut, Nfc, Phone } from "lucide-react";
import { StaffFrame } from "@/components/pad/staff";
import { tx, useLang } from "@/components/pad/lang";
import { authorizeAccess, entryLog, reportIncident, staffPhoto, staffSearchByPhone, verifyTicket } from "@/lib/pad/api";
import { useQueryClient } from "@tanstack/react-query";
import { DeskBars } from "@/components/pad/desk-bars";
import { readNfcTag } from "@/lib/pad/nfc";

// Loaded only when an agent opens the camera, so public pages stay light on 2G/3G.
const QrScanner = lazy(() => import("@/components/pad/scanner").then((m) => ({ default: m.QrScanner })));

export const Route = createFileRoute("/security")({
  beforeLoad: ({ location }) => staffPageBeforeLoad(location),
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }), component: Security });

type Verified = Awaited<ReturnType<typeof verifyTicket>>;

const labels: Record<string, [string, string]> = {
  eligible_entry: ["VALID — ELIGIBLE FOR ACCESS", "VALIDE — ÉLIGIBLE"],
  eligible_exit: ["VALID — EXIT CAN BE RECORDED", "VALIDE — SORTIE POSSIBLE"],
  expired: ["INVALID — ACCESS DENIED", "INVALIDE — ACCÈS REFUSÉ"],
  revoked: ["INVALID — ACCESS DENIED", "INVALIDE — ACCÈS REFUSÉ"],
  already_consumed: ["INVALID — ACCESS DENIED", "INVALIDE — ACCÈS REFUSÉ"],
  not_found: ["INVALID — ACCESS DENIED", "INVALIDE — ACCÈS REFUSÉ"],
  unauthorized_checkpoint: ["INVALID — ACCESS DENIED", "INVALIDE — ACCÈS REFUSÉ"],
  simulation_ticket_in_production: ["INVALID — ACCESS DENIED", "INVALIDE — ACCÈS REFUSÉ"],
  test_ticket_in_production: ["INVALID — ACCESS DENIED", "INVALIDE — ACCÈS REFUSÉ"],
  not_live_ticket: ["NOT A PAID TICKET — ACCESS DENIED (simulated/test ticket)", "TITRE NON PAYÉ — ACCÈS REFUSÉ (titre simulé/test)"],
  payment_reversed: ["INVALID — ACCESS DENIED", "INVALIDE — ACCÈS REFUSÉ"],
  identity_mismatch: ["INVALID — ACCESS DENIED", "INVALIDE — ACCÈS REFUSÉ"],
  vehicle_mismatch: ["INVALID — ACCESS DENIED", "INVALIDE — ACCÈS REFUSÉ"],
  network_unavailable: ["VERIFICATION INCOMPLETE", "VÉRIFICATION INCOMPLÈTE"],
  checkpoint_unassigned: ["VERIFICATION INCOMPLETE", "VÉRIFICATION INCOMPLÈTE"],
  payment_unverified: ["VERIFICATION INCOMPLETE", "VÉRIFICATION INCOMPLÈTE"],
  identity_outstanding: ["VERIFICATION INCOMPLETE", "VÉRIFICATION INCOMPLÈTE"],
  inspection_outstanding: ["VERIFICATION INCOMPLETE", "VÉRIFICATION INCOMPLÈTE"],
  denied: ["ENTRY DENIED", "ENTRÉE REFUSÉE"],
  forged_signature: ["FALSE CARD — FORGED QR", "CARTE FAUSSE — QR FALSIFIÉ"],
};

export function Security() {
  return (
    <StaffFrame perm="security">
      <Desk />
    </StaffFrame>
  );
}

function Desk() {
  const { lang } = useLang();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"home" | "scan" | "manual" | "phone" | "result" | "log">("home");
  const [manual, setManual] = useState("");
  const [result, setResult] = useState<Verified | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [plate, setPlate] = useState("");
  const [offline, setOffline] = useState(false);
  const [note, setNote] = useState("");
  const [logKind, setLogKind] = useState<"entry" | "exit">("entry");
  const [log, setLog] = useState<Awaited<ReturnType<typeof entryLog>>>([]);
  async function openLog(kind: "entry" | "exit") {
    setLogKind(kind);
    setLog(await entryLog({ data: { kind } }));
    setMode("log");
  }
  const [phoneQuery, setPhoneQuery] = useState("");
  const [phoneHits, setPhoneHits] = useState<Awaited<ReturnType<typeof staffSearchByPhone>> | null>(null);
  const [phoneBusy, setPhoneBusy] = useState(false);

  async function check(query: string) {
    const res = await verifyTicket({ data: { query, networkOk: !offline } });
    setResult(res);
    setMode("result");
    if (res.ticket?.photoId) {
      const pic = await staffPhoto({ data: { photoId: res.ticket.photoId } });
      setPhoto(pic ? `data:${pic.mime};base64,${pic.dataBase64}` : null);
    } else setPhoto(null);
  }

  async function decide(kind: "entry" | "exit", deny = false) {
    if (!result?.ticket) return;
    const res = await authorizeAccess({
      data: { ticketId: result.ticket.id, plate: plate || undefined, kind, deny },
    });
    const word = deny ? (lang === "fr" ? "ENTRÉE REFUSÉE" : "ENTRY DENIED") : (labels.authorized?.[lang === "fr" ? 1 : 0] ?? "ENTRY RECORDED");
    setNote(res.ok ? (deny ? word : (lang === "fr" ? "ENTRÉE ENREGISTRÉE" : "ENTRY RECORDED")) : res.code);
    if (res.ok) void queryClient.invalidateQueries({ queryKey: ["admin"] });
    if (!res.ok || deny) {
      setResult({ ...result, screen: deny ? "red" : res.screen, code: res.code });
    }
  }

  const tone = result?.screen === "green" ? "bg-success text-card" : result?.screen === "red" ? "bg-danger text-card" : "bg-warning text-ink";
  const title = result ? (labels[result.code]?.[lang === "fr" ? 1 : 0] ?? result.code) : "";

  return (
    <div className="pad-gate">
      {mode === "home" ? (
        <>
          <h1 className="font-display text-2xl font-bold text-navy">{tx(lang, "Security agent", "Agent de sécurité")}</h1>
          <p className="text-sm text-muted">{tx(lang, "Scan first. Authorize entry only after the checks pass.", "Scannez d'abord. Autorisez l'entrée seulement après les contrôles.")}</p>
          <div className="pad-actions">
            <Big icon={QrCode} tone="primary" label={tx(lang, "Scan ticket", "Scanner un titre")} onClick={() => setMode("scan")} />
            <Big icon={Nfc} label={tx(lang, "Read NFC", "Lire NFC")} onClick={() => {
              setNote(tx(lang, "Hold the sticker to this phone.", "Posez l'autocollant sur ce téléphone."));
              readNfcTag()
                .then((text) => check(text))
                .catch(() => setNote(tx(lang, "NFC needs Android Chrome and a tag written from the badge. The phone is not the chip.", "Le NFC exige Chrome sur Android et une puce écrite depuis le titre. Le téléphone n'est pas la puce.")));
            }} />
            <Big icon={Keyboard} label={tx(lang, "Manual check", "Vérification manuelle")} onClick={() => setMode("manual")} />
            <Big icon={Phone} label={tx(lang, "Search by phone", "Recherche par téléphone")} onClick={() => setMode("phone")} />
            <Big icon={LogIn} label={tx(lang, "Entry log", "Journal des entrées")} onClick={() => openLog("entry")} />
            <Big icon={LogOut} label={tx(lang, "Exit log", "Journal des sorties")} onClick={() => openLog("exit")} />
          </div>
          <label className="mt-4 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={offline} onChange={(e) => setOffline(e.target.checked)} />
            {tx(lang, "Simulate network unavailable", "Simuler réseau indisponible")}
          </label>
          {note ? <p className="mt-3 text-sm text-navy">{note}</p> : null}
        </>
      ) : null}
      {mode === "scan" ? (
        <>
          <Suspense fallback={<div className="grid h-48 place-items-center text-sm text-muted-foreground">…</div>}><QrScanner onDetect={(text) => check(text)} /></Suspense>
          <button type="button" className="mt-3 w-full rounded-md border border-line py-3" onClick={() => setMode("home")}>{tx(lang, "Back", "Retour")}</button>
        </>
      ) : null}
      {mode === "phone" ? (
        <form className="space-y-3" data-testid="phone-search" onSubmit={async (e) => {
          e.preventDefault();
          setPhoneBusy(true);
          setNote("");
          try {
            const res = await staffSearchByPhone({ data: { phone: phoneQuery } });
            setPhoneHits(res);
            if (!res.ok) setNote(res.error);
          } finally { setPhoneBusy(false); }
        }}>
          <h2 className="font-display text-xl font-bold text-navy">{tx(lang, "Search by telephone", "Recherche par téléphone")}</h2>
          <p className="text-sm text-muted">{tx(lang, "Use the number on the registration or the number that paid. Then compare the name and the photograph before you authorise.", "Utilisez le numéro d'enregistrement ou le numéro qui a payé. Comparez ensuite le nom et la photo avant d'autoriser.")}</p>
          <input className="w-full rounded-md border border-line px-3 py-3" inputMode="tel" placeholder="+237 6XX XX XX XX" value={phoneQuery} onChange={(e) => setPhoneQuery(e.target.value)} />
          <button className="w-full rounded-md bg-ocean py-3 font-semibold text-card disabled:opacity-50" type="submit" disabled={phoneBusy}>{tx(lang, "Search", "Rechercher")}</button>
          {phoneHits?.ok ? (
            <ul className="space-y-2">
              {phoneHits.tickets.length === 0 ? <li className="text-sm text-muted">{tx(lang, "No ticket matches that number.", "Aucun titre ne correspond à ce numéro.")}</li> : null}
              {phoneHits.tickets.map((t) => (
                <li key={t.reference} className="rounded-card border border-line bg-card p-3 text-sm">
                  <p className="font-semibold">{t.holderName}</p>
                  <p className="font-mono text-xs">{t.reference} · {t.idMasked || tx(lang, "No ID on ticket", "Pas de pièce sur le titre")} · {t.phoneMasked}</p>
                  <p>{lang === "fr" ? t.itemFr : t.itemEn} · {t.status} · {tx(lang, "Expires", "Expire")} {doualaLabel(t.expiresAt)}</p>
                  {t.vehiclePlate ? <p>{tx(lang, "Plate", "Immatriculation")} {t.vehiclePlate}</p> : null}
                  <button type="button" className="mt-2 rounded-md bg-navy px-3 py-2 text-xs font-semibold text-card" onClick={() => check(t.reference)}>{tx(lang, "Open and confirm identity", "Ouvrir et confirmer l'identité")}</button>
                </li>
              ))}
            </ul>
          ) : null}
          <button type="button" className="w-full rounded-md border border-line py-3" onClick={() => setMode("home")}>{tx(lang, "Back", "Retour")}</button>
        </form>
      ) : null}
      {mode === "manual" ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); check(manual); }}>
          <input className="w-full rounded-md border border-line px-3 py-3" placeholder="PAD-2026-… or QR text" value={manual} onChange={(e) => setManual(e.target.value)} />
          <button className="w-full rounded-md bg-ocean py-3 font-semibold text-card" type="submit">{tx(lang, "Verify", "Vérifier")}</button>
          <button type="button" className="w-full rounded-md border border-line py-3" onClick={async () => {
            if (manual.trim().length < 3) return;
            await reportIncident({ data: { summary: manual, ticketRef: manual } });
            setNote(tx(lang, "Incident recorded", "Incident enregistré"));
          }}>{tx(lang, "Report incident", "Signaler un incident")}</button>
        </form>
      ) : null}
      {mode === "result" && result ? (
        <div className="space-y-3">
          <div className={`pad-flash ${tone} rounded-card px-4 py-4`}>
            <p className="font-display text-xl">{title}</p>
            <p className="text-sm">{result.code}</p>
          </div>
          {"signature" in result && result.signature ? (
            <div className={`rounded-card border px-4 py-3 text-sm ${result.signature === "valid" ? "border-success bg-success/10" : result.signature === "invalid" ? "border-danger bg-danger/10" : "border-warning bg-warning/10"}`}>
              <p className="font-semibold">
                {result.signature === "valid"
                  ? tx(lang, "QR signature: genuine (signed by the port)", "Signature du QR : authentique (signée par le port)")
                  : result.signature === "invalid"
                    ? tx(lang, "QR signature: FALSE — keep the card and call the supervisor", "Signature du QR : FAUSSE — retenez la carte et appelez le superviseur")
                    : tx(lang, "Typed number or old card: no signature. Check the security code below.", "Numéro saisi ou ancienne carte : pas de signature. Vérifiez le code de sécurité ci-dessous.")}
              </p>
              {"control" in result && result.control ? (
                <p className="mt-1">
                  {tx(lang, "Security code on a genuine card:", "Code de sécurité d'une vraie carte :")}{" "}
                  <span className="rounded bg-ink px-2 py-0.5 font-mono font-bold tracking-widest text-card">{result.control}</span>
                </p>
              ) : null}
            </div>
          ) : null}
          {result.ticket ? (
            <div className="rounded-card border border-line bg-card p-4 text-sm">
              <div className="flex gap-3">
                {photo ? (
                  <div className="h-28 w-28 shrink-0 overflow-hidden rounded-full">
                    <img src={photo} alt="" className="h-full w-full object-cover" />
                  </div>
                ) : <div className="h-28 w-28 shrink-0 rounded-full bg-cloud" />}
                <div>
                  <p className="font-semibold">{result.ticket.holderName}</p>
                  <p className="text-xs font-semibold tracking-wide">{result.ticket.idType === "passport" ? tx(lang, "Passport", "Passeport") : result.ticket.idType === "cni" ? tx(lang, "National identity card", "Carte nationale d'identité") : (result.ticket.idType && result.ticket.idType !== "none" ? result.ticket.idType : tx(lang, "Identity document", "Pièce d'identité"))}</p>
                  <p className="font-mono text-lg">{result.ticket.idNumber || result.ticket.idMasked || tx(lang, "No identity on ticket", "Pas d'identité sur le titre")}</p>
                  <p>{result.ticket.reference}</p>
                  <p>{result.ticket.itemEn}</p>
                  <p className="mt-1 rounded-md bg-gold px-2 py-1 font-semibold text-ink">{tx(lang, "Valid until", "Valable jusqu'au")} {doualaLabel(result.ticket.expiresAt)}</p>
                </div>
              </div>
              <p className="mt-2 tabular-nums">{fcfa(result.ticket.amount)} · {result.ticket.method}</p>
              <p>{tx(lang, "Expires", "Expire")} {doualaLabel(result.ticket.expiresAt)}</p>
              {result.ticket.watermark ? <p className="font-semibold text-danger">{result.ticket.watermark}</p> : null}
              {(() => {
                const t = result.ticket as typeof result.ticket & { vehicleType?: string | null; vehicleMake?: string | null; vehicleModel?: string | null; vehicleColour?: string | null; vehicleAxles?: number | null; vehicleGrossKg?: number | null; vehicleLengthM?: number | null; cargo?: string | null; categorySlug?: string | null };
                const k = cardKind({ categorySlug: t.categorySlug, vehicleType: t.vehicleType, itemEn: t.itemEn, vehicleGrossKg: t.vehicleGrossKg });
                if (!t.vehiclePlate && k === "person") return null;
                return (
                  <div data-testid="scan-vehicle" className={`mt-3 rounded-md border-2 p-3 ${k === "truck" ? "border-[#f59e0b] bg-[#fffbeb]" : "border-[#0f766e] bg-[#f0fdfa]"}`}>
                    <p className="text-xs font-bold tracking-wide">{k === "truck" ? tx(lang, "HEAVY VEHICLE · TRUCK", "POIDS LOURD · CAMION") : tx(lang, "VEHICLE", "VÉHICULE")}</p>
                    <p className="mt-2 text-[0.65rem] font-bold uppercase tracking-[0.12em] text-navy">{tx(lang, "Plate on the server record", "Plaque enregistrée sur le serveur")}</p>
                    <p className="mt-1 inline-block rounded border-2 border-ink bg-white px-2 font-mono text-2xl font-bold tracking-widest" data-testid="server-plate">{t.vehiclePlate || "—"}</p>
                    <p className="mt-1">{[t.vehicleType ? vehicleTypeLabel(t.vehicleType, lang) : "", [t.vehicleMake, t.vehicleModel].filter(Boolean).join(" "), t.vehicleColour ?? ""].filter(Boolean).join(" · ")}</p>
                    <p className="tabular-nums">{[t.vehicleAxles ? `${t.vehicleAxles} ${tx(lang, "axles", "essieux")}` : "", formatMass(t.vehicleGrossKg, lang), formatLength(t.vehicleLengthM, lang)].filter(Boolean).join(" · ")}</p>
                    {t.cargo ? <p>{tx(lang, "Cargo / purpose", "Marchandise / motif")}: {t.cargo}</p> : null}
                    <p className="mt-1 text-xs">{tx(lang, "Compare this server plate with the physical plate and with the card. Do not trust a photograph or an edited image alone.", "Comparez cette plaque serveur avec la plaque physique et avec la carte. Ne vous fiez pas à une photo ou à une image retouchée.")}</p>
                  </div>
                );
              })()}
            </div>
          ) : null}
          {result.ticket ? (
            <div className="space-y-2 rounded-card border border-line bg-card p-4">
              <p className="text-sm">{tx(lang, "Compare the card with the person. You do not need to retype the document number.", "Comparez la carte avec la personne. Il n'est pas nécessaire de ressaisir le numéro de la pièce.")}</p>
              {result.ticket.vehiclePlate ? (
                <input className="w-full rounded-md border border-line px-3 py-3" placeholder={tx(lang, "Plate, only if it does not match", "Plaque, seulement si elle ne correspond pas")} value={plate} onChange={(e) => setPlate(e.target.value)} />
              ) : null}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button type="button" className="rounded-md bg-success py-3 font-semibold text-card" onClick={() => decide(result.code === "eligible_exit" ? "exit" : "entry", false)}>
                  {result.code === "eligible_exit" ? tx(lang, "Authorise exit", "Autoriser la sortie") : tx(lang, "Authorise entry", "Autoriser l'entrée")}
                </button>
                <button type="button" className="rounded-md bg-danger py-3 font-semibold text-card" onClick={() => decide(result.code === "eligible_exit" ? "exit" : "entry", true)}>
                  {result.code === "eligible_exit" ? tx(lang, "Deny exit", "Refuser la sortie") : tx(lang, "Deny entry", "Refuser l'entrée")}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="w-full rounded-md border border-line py-3" onClick={() => reportIncident({ data: { summary: result.code, ticketRef: result.ticket?.reference } })}>
              {tx(lang, "Report", "Signaler")}
            </button>
          )}
          {note ? <p className="text-sm font-semibold">{note}</p> : null}
          <button type="button" className="w-full rounded-md bg-navy py-3 font-semibold text-card" onClick={() => { setMode("home"); setNote(""); }}>{tx(lang, "Scan another", "Scanner un autre")}</button>
        </div>
      ) : null}
      {mode === "log" ? (
        <div className="pad-log">
          <h2>{logKind === "exit" ? tx(lang, "Exit log", "Journal des sorties") : tx(lang, "Entry log", "Journal des entrées")}</h2>
          <p>{log.length === 0 ? tx(lang, "No movements recorded yet.", "Aucun mouvement enregistré.") : tx(lang, `${log.length} latest movements`, `${log.length} derniers mouvements`)}</p>
          {log.length > 0 ? (
            <DeskBars
              color="#0a2844"
              xKey="hour"
              yKey="n"
              data={hourCounts(log.map((row) => row.at))}
            />
          ) : null}
          <ol>
            {log.map((row, i) => (
              <li key={`${row.reference}-${row.at}-${i}`} className={row.result === "authorized" ? "is-ok" : "is-bad"}>
                <div>
                  <time>{doualaLabel(row.at)}</time>
                  <span>{row.result === "authorized" ? tx(lang, "Authorised", "Autorisé") : row.result}</span>
                </div>
                <strong>{row.holder}</strong>
                <p className="font-mono">{row.reference}{row.plate ? ` · ${row.plate}` : ""}</p>
                <p>{[row.gate, row.agent].filter(Boolean).join(" · ") || tx(lang, "Gate not recorded", "Poste non enregistré")}</p>
              </li>
            ))}
          </ol>
          <button type="button" className="mt-3 w-full rounded-md border border-line py-3" onClick={() => setMode("home")}>{tx(lang, "Back", "Retour")}</button>
        </div>
      ) : null}
    </div>
  );
}

function hourCounts(stamps: string[]) {
  const counts = new Map<string, number>();
  for (const stamp of stamps) {
    const hour = `${String(new Date(stamp).getHours()).padStart(2, "0")}:00`;
    counts.set(hour, (counts.get(hour) ?? 0) + 1);
  }
  return [...counts.entries()].map(([hour, n]) => ({ hour, n }));
}

function Big({ icon: Icon, label, onClick, tone = "surface" }: { icon: typeof QrCode; label: string; onClick: () => void; tone?: "primary" | "surface" }) {
  return (
    <button type="button" onClick={onClick} className={tone === "primary" ? "pad-tile is-primary" : "pad-tile"}>
      <Icon />
      {label}
    </button>
  );
}
