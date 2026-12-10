import { useEffect, useRef, useState } from "react";
import { tx, useLang, type Lang } from "@/components/pad/lang";
import { cardKind, doualaLabel, formatLength, formatMass, vehicleTypeLabel } from "@/lib/pad/domain";
import { ticketStatus } from "@/lib/pad/ticket-state";
import { guillochePaths, verifyKit } from "@/lib/pad/marks";
import { StyledQr } from "@/components/pad/styled-qr";
import { Mark, TRADITION } from "@/components/pad/port-marks";
import { entryTypeLabel, validityRule } from "@/lib/pad/card-validity";
import { AuthoritySignature, useCardSignature, DiffractivePatch, HoloPortraitStripe, FoilSeal, GhostPortrait, HoloEmblems, OfficialStamp, SecurityThread, SideSerial, WouriPhotoBand } from "@/components/pad/card-security";

export type TicketDto = {
  reference: string;
  environment: string;
  watermark: string | null;
  categoryEn: string;
  categoryFr: string;
  itemEn: string;
  itemFr: string;
  holderName: string;
  idMasked: string | null;
  idNumber?: string | null;
  idType?: string | null;
  companyName: string | null;
  employeeRef?: string | null;
  vehiclePlate: string | null;
  amount: number;
  method: string;
  paymentReference: string;
  status: string;
  startsAt: string;
  expiresAt: string;
  issuedAt: string;
  assumption: string;
  qr: string | null;
  photoId: string | null;
  /** Keyed control code from the server (cannot be computed by a forger). */
  control?: string | null;
  /** Short authenticity seal derived from the keyed signature (not the secret). */
  seal?: string | null;
  /** Keyed check printed on the plate, bound to this ticket's registration. */
  plateCheck?: string | null;
  /** Signed QR payload: PAD2.<reference>.<signature>. */
  qrPayload?: string | null;
  categorySlug?: string | null;
  zones?: string[];
  zonesFr?: string[];
  entryMode?: string;
  usesRemaining?: number;
  vehicleType?: string | null;
  vehicleMake?: string | null;
  vehicleModel?: string | null;
  vehicleColour?: string | null;
  vehicleAxles?: number | null;
  /** Gross vehicle weight, kilograms. */
  vehicleGrossKg?: number | null;
  /** Overall length, metres. */
  vehicleLengthM?: number | null;
  cargo?: string | null;
};

/** Access class letter and colour, in the spirit of port badge zones (Lomé, Mombasa). */
const CLASSES: Record<string, { letter: string; tone: string; en: string; fr: string }> = {
  personal: { letter: "P", tone: "#12679b", en: "Pedestrian", fr: "Piéton" },
  vehicle: { letter: "V", tone: "#087e80", en: "Vehicle", fr: "Véhicule" },
  parking: { letter: "T", tone: "#b45309", en: "Truck park", fr: "Parc camions" },
  company: { letter: "C", tone: "#0a2844", en: "Company", fr: "Société" },
  stevedore: { letter: "S", tone: "#7c2d12", en: "Stevedoring", fr: "Acconage" },
};

function classOf(t: TicketDto) {
  const slug = t.categorySlug ?? guessSlug(t.categoryEn);
  return CLASSES[slug] ?? { letter: "A", tone: "#0a2844", en: "Access", fr: "Accès" };
}

function guessSlug(name: string) {
  const n = name.toLowerCase();
  if (n.includes("vehicle")) return "vehicle";
  if (n.includes("parking")) return "parking";
  if (n.includes("company")) return "company";
  if (n.includes("stevedor")) return "stevedore";
  return "personal";
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function clock(ms: number) {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Douala", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(ms);
}

function documentKind(type: string | null | undefined, lang: Lang) {
  if (type === "passport") return tx(lang, "Passport", "Passeport");
  if (type === "cni") return tx(lang, "National ID (CNI)", "CNI");
  if (type && type !== "none") return type;
  return tx(lang, "ID document", "Pièce d'identité");
}

function visibleWatermark(watermark: string | null | undefined) {
  if (!watermark || watermark === "SIMULATED") return null;
  return watermark;
}

function CardAtmosphere() {
  return (
    <>
      <HoloEmblems />
      <div className="holo-laminate opacity-50" aria-hidden />
    </>
  );
}

/** Machine-readable style line: issuer, reference, control, expiry (YYMMDD). */
function mrz(t: TicketDto, control: string) {
  const d = new Date(t.expiresAt);
  const ymd = Number.isNaN(d.getTime()) ? "000000" : d.toISOString().slice(2, 10).replace(/-/g, "");
  const name = t.holderName.toUpperCase().normalize("NFD").replace(/[^A-Z ]/g, "").trim().replace(/\s+/g, "<");
  const l1 = `PA<CMR<${t.reference.replace(/-/g, "")}<${control}`.padEnd(36, "<").slice(0, 36);
  const l2 = `${name}<<${ymd}`.padEnd(36, "<").slice(0, 36);
  return [l1, l2];
}

export function TicketView({ ticket, photo }: { ticket: TicketDto; photo?: string | null }) {
  const { lang } = useLang();
  const [note, setNote] = useState("");
  const [face, setFace] = useState<"front" | "back">("front");
  const [both, setBoth] = useState(false);
  const frontRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const kind = cardKind(ticket);
  const pageUrl = typeof window === "undefined" ? `/ticket/${ticket.reference}` : `${window.location.origin}/ticket/${ticket.reference}`;

  function sendEmail() {
    const subject = encodeURIComponent(`PAD Smart Access ${ticket.reference}`);
    const body = encodeURIComponent(["PAD Smart Access — Douala Port Security", ticket.holderName, ticket.reference, doualaLabel(ticket.expiresAt), pageUrl].join("\n"));
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  }

  async function capture(node: HTMLElement) {
    const { domToBlob } = await import("modern-screenshot");
    const blob = await domToBlob(node, { scale: 2, backgroundColor: "#ffffff" });
    if (!blob) throw new Error("empty");
    return blob;
  }

  async function withBothFaces<T>(run: () => Promise<T>) {
    setBoth(true);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    try {
      return await run();
    } finally {
      setBoth(false);
    }
  }

  function save(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function downloadPdf() {
    setNote(tx(lang, "Preparing the PDF…", "Préparation du PDF…"));
    try {
      await withBothFaces(async () => {
        const { PDFDocument } = await import("pdf-lib");
        const doc = await PDFDocument.create();
        doc.setTitle(`PAD Smart Access ${ticket.reference}`);
        doc.setAuthor("PAD Smart Access");
        for (const node of [frontRef.current, backRef.current]) {
          if (!node) continue;
          const png = await doc.embedPng(new Uint8Array(await (await capture(node)).arrayBuffer()));
          const page = doc.addPage([png.width, png.height]);
          page.drawImage(png, { x: 0, y: 0, width: png.width, height: png.height });
        }
        save(new Blob([(await doc.save()) as unknown as BlobPart], { type: "application/pdf" }), `${ticket.reference}.pdf`);
      });
      setNote("");
    } catch {
      setNote(tx(lang, "The file could not be prepared.", "Le fichier n'a pas pu être préparé."));
    }
  }

  async function downloadPng() {
    setNote(tx(lang, "Preparing the image…", "Préparation de l'image…"));
    try {
      const node = face === "front" ? frontRef.current : backRef.current;
      if (node) save(await capture(node), `${ticket.reference}-${face}.png`);
      setNote(tx(lang, "Image saved. Keep it in your gallery for weak network areas.", "Image enregistrée. Gardez-la dans votre galerie pour les zones sans réseau."));
    } catch {
      setNote(tx(lang, "The file could not be prepared.", "Le fichier n'a pas pu être préparé."));
    }
  }

  async function shareTicket() {
    const text = `${ticket.holderName}\n${ticket.reference}\n${tx(lang, "Valid until", "Valable jusqu'au")} ${doualaLabel(ticket.expiresAt)}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: ticket.reference, text, url: pageUrl });
      } catch {
        /* user closed the share sheet */
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${pageUrl}`);
      setNote(tx(lang, "Link copied.", "Lien copié."));
    } catch {
      setNote(pageUrl);
    }
  }

  const btn = "min-h-11 flex-1 rounded-md px-3 text-sm font-semibold";
  return (
    <div className="pad-card-wrap">
      <div className="no-print mx-auto mb-3 flex max-w-[26rem] rounded-md border border-line bg-card p-1 text-sm" role="tablist" aria-label={tx(lang, "Card side", "Face de la carte")}>
        {(["front", "back"] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={face === f}
            className={`min-h-10 flex-1 rounded font-semibold ${face === f ? "bg-navy text-card" : "text-navy"}`}
            onClick={() => setFace(f)}
          >
            {f === "front" ? tx(lang, "Front", "Recto") : tx(lang, "Back", "Verso")}
          </button>
        ))}
      </div>
      <div className="pad-card-faces mx-auto flex max-w-[56rem] flex-wrap items-start justify-center gap-4">
        <div ref={frontRef} className={`card-face w-full max-w-[24rem] ${face === "front" || both ? "" : "hidden"}`}>
          {kind === "person" ? <CardFront ticket={ticket} photo={photo} lang={lang} /> : <VehicleCardFront ticket={ticket} photo={photo} lang={lang} kind={kind} />}
        </div>
        <div ref={backRef} className={`card-face w-full max-w-[24rem] ${face === "back" || both ? "" : "hidden"}`}>
          {kind === "person" ? <CardBack ticket={ticket} lang={lang} /> : <VehicleCardBack ticket={ticket} lang={lang} kind={kind} />}
        </div>
      </div>
      <div className="no-print mx-auto mt-3 grid max-w-[26rem] grid-cols-2 gap-2">
        <button type="button" className={`${btn} bg-navy text-card`} onClick={() => { downloadPdf().catch(() => undefined); }}>{tx(lang, "Download PDF", "Télécharger PDF")}</button>
        <button type="button" className={`${btn} border border-navy text-navy`} onClick={() => { downloadPng().catch(() => undefined); }}>{tx(lang, "Save image", "Image (PNG)")}</button>
        <button type="button" className={`${btn} border border-navy text-navy`} onClick={() => { shareTicket().catch(() => undefined); }}>{tx(lang, "Share", "Partager")}</button>
        <button type="button" className={`${btn} border border-navy text-navy`} onClick={() => window.print()}>{tx(lang, "Print", "Imprimer")}</button>
        <button type="button" className={`${btn} col-span-2 border border-line text-navy`} onClick={sendEmail}>{tx(lang, "Send by e-mail", "Envoyer par e-mail")}</button>
      </div>
      {note ? <p className="no-print mx-auto mt-2 max-w-[26rem] text-sm text-navy" role="status">{note}</p> : null}
    </div>
  );
}

function CardFront({ ticket, photo, lang }: { ticket: TicketDto; photo?: string | null; lang: Lang }) {
  const now = useNow();
  const state = ticketStatus(ticket, now);
  const cls = classOf(ticket);
  const kit = verifyKit(ticket.reference);
  const control = ticket.control || kit.control;
  const category = lang === "fr" ? ticket.categoryFr : ticket.categoryEn;
  const item = lang === "fr" ? ticket.itemFr : ticket.itemEn;
  const payload = ticket.qrPayload || ticket.reference;
  return (
    <article className="pad-card relative w-full overflow-hidden rounded-[18px] border border-[#0a2844]/30 text-[#07131c] shadow-quiet" style={{ background: "linear-gradient(172deg, #eef5ff 0%, #fffbea 38%, #effaf3 68%, #fdf1f4 100%)" }} aria-label={tx(lang, "Port access card", "Carte d'accès portuaire")}>
      <Rosette seed={ticket.reference} />
      <CardAtmosphere />
      <SecurityThread className="top-0 bottom-0" />
      <SideSerial reference={ticket.reference} className="top-[42%]" />
      <div className="pad-watermark" aria-hidden>PAD</div>
      <header className="holo-sheen relative flex items-center gap-2.5 bg-[#0a2844] px-3 py-2.5 text-white">
        <img src="/brand/pad-logo.png" alt="Port Autonome de Douala" className="h-10 w-10 shrink-0 rounded bg-white object-contain p-0.5" width="40" height="40" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-[0.5rem] font-semibold tracking-[0.12em] text-[#FCD116]">RÉPUBLIQUE DU CAMEROUN · PAIX – TRAVAIL – PATRIE</p>
          <p className="font-display text-[0.95rem]">Port Autonome de Douala</p>
          <p className="text-[0.56rem] tracking-[0.1em] text-white/80">PAD SMART ACCESS · PORT ACCESS CARD</p>
        </div>
        <img src="/brand/dps-shield.png" alt="" className="h-10 w-10 shrink-0 object-contain" width="40" height="40" />
        <span className="foil-line absolute inset-x-0 bottom-0 h-[3px]" aria-hidden />
      </header>
      <div className="flex h-1" aria-hidden>
        <span className="flex-1 bg-[#007A5E]" />
        <span className="flex-1 bg-[#CE1126]" />
        <span className="flex-1 bg-[#FCD116]" />
      </div>

      <div className="relative flex items-center justify-between gap-2 px-3 py-2 text-white" style={{ background: state.tone }}>
        <p className="text-sm font-bold tracking-wide" data-testid="ticket-status" data-status={state.key}>{tx(lang, state.en, state.fr)}</p>
        <p className="flex items-center gap-1.5 font-mono text-xs tabular-nums" title={tx(lang, "Live clock: a screenshot cannot move", "Horloge en direct : une capture d'écran ne bouge pas")}>
          <span className="pad-live-dot" aria-hidden />
          {tx(lang, "LIVE", "DIRECT")} {clock(now)}
        </p>
      </div>
      {visibleWatermark(ticket.watermark) ? (
        <p className="relative bg-[#FCD116] px-3 py-1.5 text-center text-xs font-bold text-[#07131c]">{visibleWatermark(ticket.watermark)}. {tx(lang, "Not valid for port access.", "Non valable pour l'accès au port.")}</p>
      ) : null}

      <div className="relative grid grid-cols-[6.5rem_1fr] gap-3 px-3 pt-3">
        <div className="relative">
          <div className="holo-rim rounded-xl p-[3px]">
            <div className="relative h-[8.25rem] w-full overflow-hidden rounded-[10px] bg-[#eef2f5]">
              {photo ? (
                <img src={photo} alt={tx(lang, "Holder photograph", "Photo du titulaire")} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-1 px-2 text-center text-[0.65rem] text-[#536779]">
                  <svg viewBox="0 0 24 24" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
                  {tx(lang, "No photo — show ID", "Sans photo — présentez la CNI")}
                </div>
              )}
              <HoloPortraitStripe />
            </div>
          </div>
          <DiffractivePatch className="absolute -bottom-2 -right-2 h-11 w-10" />
        </div>
        <dl className="relative min-w-0 space-y-1.5 text-sm">
          <GhostPortrait photo={photo} className="absolute -right-1 top-6 h-24 w-20" />
          <div>
            <dt className="pad-k">{tx(lang, "Holder", "Titulaire")}</dt>
            <dd className="font-display text-lg leading-tight text-[#0a2844] break-words">{ticket.holderName}</dd>
          </div>
          <div>
            <dt className="pad-k">{tx(lang, "Access", "Accès")}</dt>
            <dd className="font-semibold leading-snug">{category}</dd>
            {item !== category ? <dd className="text-xs text-[#536779]">{item}</dd> : null}
          </div>
          {ticket.idMasked ? (
            <div>
              <dt className="pad-k">{documentKind(ticket.idType, lang)}</dt>
              <dd className="font-mono tracking-wide">{ticket.idMasked}</dd>
            </div>
          ) : null}
          {ticket.companyName ? (
            <div>
              <dt className="pad-k">{tx(lang, "Company", "Société")}</dt>
              <dd className="font-semibold break-words">{ticket.companyName}{ticket.employeeRef ? ` · ${ticket.employeeRef}` : ""}</dd>
            </div>
          ) : null}
          {ticket.vehiclePlate ? (
            <div>
              <dt className="pad-k">{tx(lang, "Plate", "Immatriculation")}</dt>
              <dd><span className="inline-block rounded border-2 border-[#07131c] bg-white px-1.5 font-mono text-sm font-bold tracking-wider">{ticket.vehiclePlate}</span></dd>
            </div>
          ) : null}
        </dl>
      </div>
      <WouriPhotoBand className="mx-3 mt-3 h-[4.75rem]" imgClassName="absolute right-[-2%] top-[-26%] h-[152%] w-auto max-w-none">
        <PhotoBandClass letter={cls.letter} tone={cls.tone} nameEn={cls.en} nameFr={cls.fr} lang={lang} />
      </WouriPhotoBand>

      <div className="relative mx-3 mt-3 grid grid-cols-3 overflow-hidden rounded-lg text-white">
        <DateCell tone="#0a2844" label={tx(lang, "ISSUED", "ÉMIS LE")} value={doualaLabel(ticket.issuedAt)} seed={`${ticket.reference}-i`} />
        <DateCell tone="#007A5E" label={tx(lang, "VALID FROM", "VALABLE DU")} value={doualaLabel(ticket.startsAt)} seed={`${ticket.reference}-f`} />
        <DateCell tone="#CE1126" label={tx(lang, "EXPIRES", "EXPIRE LE")} value={doualaLabel(ticket.expiresAt)} seed={`${ticket.reference}-t`} />
      </div>

      <div className="relative mt-3 grid grid-cols-[1fr_8.5rem] items-center gap-3 px-3">
        <div className="min-w-0 space-y-2">
          <div>
            <p className="pad-k">{tx(lang, "Ticket number", "N° du titre")}</p>
            <p className="whitespace-nowrap font-mono text-[0.8rem] font-bold text-[#007A5E]">{ticket.reference}</p>
          </div>
          <div>
            <p className="pad-k">{tx(lang, "Security code", "Code de sécurité")}</p>
            <div className="mt-0.5 grid grid-cols-6 gap-0.5">
              {control.split("").map((c, i) => (
                <span key={i} className="holo-window flex h-7 items-center justify-center rounded font-mono text-sm font-bold">{c}</span>
              ))}
            </div>
          </div>
          <p className="text-[0.62rem] leading-snug text-[#536779]">{tx(lang, "The agent's scanner shows the same code. If it differs, the card is false.", "Le scanner de l'agent affiche le même code. S'il diffère, la carte est fausse.")}</p>
          <div className="flex items-start gap-1">
            <FoilSeal seal={ticket.seal} lang={lang} />
            <OfficialStamp issuedAt={ticket.issuedAt} lang={lang} className="-ml-3 mt-1 h-[5.5rem] w-[5.5rem] shrink-0 rotate-[-14deg] opacity-90 mix-blend-multiply" />
          </div>
        </div>
        <div className="holo-rim rounded-xl p-[3px]">
          <div className="rounded-[10px] bg-white p-1.5">
            <StyledQr value={payload} />
          </div>
        </div>
      </div>

      <div className="relative mt-3 flex items-center justify-between gap-2 border-t border-dashed border-[#0a2844]/25 px-3 py-2 text-xs">
        <span><span className="pad-k mr-1">{tx(lang, "Paid", "Payé")}</span><strong className="tabular-nums">{new Intl.NumberFormat("fr-FR").format(ticket.amount)} FCFA</strong></span>
        <span className="flex items-center gap-1.5">
          <img src={ticket.method === "mtn" ? "/brand/mtn.svg" : "/brand/orange-money.svg"} alt="" className="h-4 w-auto" width="24" height="16" />
          <span className="font-mono">{ticket.paymentReference}</span>
        </span>
      </div>
      <Microtext text={`PAD SMART ACCESS ${ticket.reference} ${control} DOUALA PORT SECURITY`} />
      <div className="relative flex justify-between bg-[#0a2844] px-3 py-1 text-[#FCD116]" aria-hidden>
        {TRADITION.slice(0, 8).map((m) => <Mark key={m.name} d={m.d} className="h-3.5 w-3.5" />)}
      </div>
    </article>
  );
}

function CardBack({ ticket, lang }: { ticket: TicketDto; lang: Lang }) {
  const kit = verifyKit(ticket.reference);
  const control = ticket.control || kit.control;
  const [l1, l2] = mrz(ticket, control);
  const zones = (lang === "fr" && ticket.zonesFr?.length ? ticket.zonesFr : ticket.zones) ?? [];
  const vr = validityRule(ticket);
  const signature = useCardSignature();
  const cls = classOf(ticket);
  const rules: [string, string][] = [
    ["Show this card and your ID at the gate.", "Présentez cette carte et votre pièce d'identité au poste."],
    ["Personal and not transferable. Lending it is an offence.", "Personnelle et incessible. La prêter est une infraction."],
    [vr.en, vr.fr],
    ["A screenshot is not enough: the agent scans the code live.", "Une capture d'écran ne suffit pas : l'agent scanne le code en direct."],
    ["Lost or stolen? Call the port so the card can be cancelled.", "Perdue ou volée ? Appelez le port pour l'annuler."],
  ];
  return (
    <article className="pad-card relative w-full overflow-hidden rounded-[18px] border border-[#0a2844]/30 bg-white text-[#07131c] shadow-quiet" aria-label={tx(lang, "Back of the card", "Verso de la carte")}>
      <Rosette seed={`${ticket.reference}-back`} />
      <HoloEmblems opacity={0.22} />
      <SecurityThread className="top-0 bottom-0" />
      <div className="relative flex items-center justify-between bg-[#0a2844] px-3 py-2 text-white">
        <p className="font-display text-sm">{tx(lang, "Conditions of use", "Conditions d'utilisation")}</p>
        <p className="font-mono text-[0.65rem] text-[#FCD116]">{ticket.reference}</p>
      </div>
      <div className="flex h-1" aria-hidden>
        <span className="flex-1 bg-[#007A5E]" />
        <span className="flex-1 bg-[#CE1126]" />
        <span className="flex-1 bg-[#FCD116]" />
      </div>
      <RuleList rules={rules} badge={{ background: "#0a2844", color: "#fff" }} />
      <div className="relative mx-3 rounded-lg border border-[#0a2844]/20 bg-white/80 p-2.5 text-xs">
        <p className="pad-k">{tx(lang, "Accepted at", "Accepté aux postes")}</p>
        <p className="mt-0.5 font-semibold text-[#0a2844]">{zones.length ? zones.join(" · ") : tx(lang, "Checkpoints assigned by the port", "Postes désignés par le port")}</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="col-span-2"><ClassChip letter={cls.letter} tone={cls.tone} en={cls.en} fr={cls.fr} lang={lang} /></div>
          <div>
            <p className="pad-k">{tx(lang, "Entry type", "Type d'entrée")}</p>
            <p className="font-semibold">{entryLabel(ticket, lang)}</p>
          </div>
          <div>
            <p className="pad-k">{tx(lang, "Issuer", "Émetteur")}</p>
            <p className="font-semibold">Douala Port Security</p>
          </div>
        </div>
      </div>
      <div className="relative mx-3 mt-2 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-[#f0f5f8] p-2">
          <p className="pad-k">{tx(lang, "Help line", "Assistance")}</p>
          <p className="font-semibold">(+237) 233 420 133</p>
        </div>
        <div className="rounded-lg bg-[#f0f5f8] p-2">
          <p className="pad-k">{tx(lang, "Check a card", "Vérifier une carte")}</p>
          <p className="font-semibold break-all">{typeof window === "undefined" ? "/verify" : `${window.location.host}/verify`}</p>
        </div>
      </div>
      <div className="relative mx-3 mt-2 flex items-center gap-2 rounded-lg border border-[#0a2844]/15 p-2">
        <FoilSeal seal={ticket.seal} lang={lang} size="4.25rem" />
        <p className="text-[0.66rem] leading-snug text-[#536779]">
          {tx(
            lang,
            "Security features: signed QR bound to the validity dates, keyed security code, authenticity seal, live clock, guilloche background unique to this card, and microtext. Agents verify the QR on the server; the picture alone proves nothing.",
            "Sécurité : QR signé lié aux dates de validité, code de sécurité à clé, sceau d'authenticité, horloge en direct, fond guilloché propre à cette carte et microtexte. L'agent vérifie le QR sur le serveur ; l'image seule ne prouve rien.",
          )}
        </p>
      </div>
      <AuthoritySignature issuedAt={ticket.issuedAt} lang={lang} signature={signature} />
      <div className="relative mt-3 bg-[#f4f1ea] px-3 py-2 font-mono text-[0.68rem] leading-tight tracking-[0.12em] text-[#07131c]" aria-label={tx(lang, "Machine readable line", "Ligne lisible par machine")}>
        <p className="overflow-hidden whitespace-nowrap">{l1}</p>
        <p className="overflow-hidden whitespace-nowrap">{l2}</p>
      </div>
      <p className="relative px-3 py-1.5 text-[0.6rem] leading-snug text-[#536779]">{ticket.assumption}</p>
      <Microtext text={`RÉPUBLIQUE DU CAMEROUN PAIX TRAVAIL PATRIE ${ticket.reference}`} />
    </article>
  );
}

function entryLabel(ticket: TicketDto, lang: Lang) {
  return entryTypeLabel(ticket, lang);
}

/** Class letter, colour and name, printed on the back of every card. */
function ClassChip({ letter, tone, ink = "#ffffff", en, fr, lang }: { letter: string; tone: string; ink?: string; en: string; fr: string; lang: Lang }) {
  return (
    <div className="flex items-center gap-2" data-testid="class-chip">
      <span className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-md leading-none" style={{ background: tone, color: ink }}>
        <span className="text-[0.4rem] font-black tracking-[0.14em]">{tx(lang, "CLASS", "CLASSE")}</span>
        <span className="font-display text-xl">{letter}</span>
      </span>
      <div>
        <p className="pad-k">{tx(lang, "Access class", "Classe d'accès")}</p>
        <p className="font-semibold text-[#0a2844]">{tx(lang, en, fr)}</p>
      </div>
    </div>
  );
}

/** Numbered rules. The validity rule is always point 3 and is highlighted. */
function RuleList({ rules, badge }: { rules: [string, string][]; badge: { background: string; color: string } }) {
  const { lang } = useLang();
  return (
    <ol className="relative space-y-1.5 px-4 py-3 text-[0.8rem] leading-snug">
      {rules.map(([en, fr], i) => (
        <li key={i} className={`flex gap-2 ${i === 2 ? "-mx-1.5 rounded-md bg-[#FCD116]/30 px-1.5 py-1 font-medium" : ""}`} data-testid={i === 2 ? "rule-validity" : undefined}>
          <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[0.6rem] font-bold" style={badge}>{i + 1}</span>
          <span>{tx(lang, en, fr)}</span>
        </li>
      ))}
    </ol>
  );
}

function DateCell({ tone, label, value, seed }: { tone: string; label: string; value: string; seed: string }) {
  return (
    <div className="relative overflow-hidden px-2 py-1.5" style={{ background: tone }}>
      <div className="pointer-events-none absolute inset-0 opacity-30" aria-hidden><Guilloche seed={seed} /></div>
      <p className="relative text-[0.55rem] font-semibold tracking-[0.12em] opacity-90">{label}</p>
      <p className="relative text-[0.72rem] font-semibold leading-tight tabular-nums">{value}</p>
    </div>
  );
}

function Microtext({ text }: { text: string }) {
  return (
    <p className="relative overflow-hidden whitespace-nowrap px-3 py-0.5 font-mono text-[0.42rem] tracking-[0.18em]" aria-hidden>
      <span className="iris-print">{Array.from({ length: 6 }, () => text).join(" · ")}</span>
    </p>
  );
}

function Guilloche({ seed }: { seed: string }) {
  const paths = guillochePaths(seed);
  return (
    <svg viewBox="0 0 360 52" className="h-full w-full text-white" preserveAspectRatio="none" aria-hidden>
      {paths.map((d, index) => <path key={index} d={d} fill="none" stroke="currentColor" strokeWidth="0.7" />)}
    </svg>
  );
}

/** Seeded spirograph rosette: every card's background is unique and hard to redraw by hand. */
function Rosette({ seed }: { seed: string }) {
  let n = 2166136261;
  for (const ch of seed) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  const R = 70 + (n & 15);
  const r = 23 + ((n >>> 4) & 15);
  const d = 30 + ((n >>> 8) & 31);
  let path = "";
  for (let i = 0; i <= 720; i += 1) {
    const t = (i / 720) * Math.PI * 2 * r;
    const x = 200 + (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t);
    const y = 260 + (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t);
    path += `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return (
    <svg viewBox="0 0 400 520" className="pointer-events-none absolute inset-0 h-full w-full text-[#12679b] opacity-[0.09]" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <path d={path} fill="none" stroke="currentColor" strokeWidth="0.6" />
      {Array.from({ length: 14 }, (_, i) => (
        <path key={i} d={`M0 ${40 + i * 34} C 100 ${20 + i * 34}, 300 ${60 + i * 34}, 400 ${40 + i * 34}`} fill="none" stroke="currentColor" strokeWidth="0.4" />
      ))}
    </svg>
  );
}

// ── Vehicle and truck cards ──────────────────────────────────────────────
// Different header colour, a big plate as the hero (readable at about 3 m),
// a vehicle class icon and a tread-pattern security background. QR signing,
// security code, live clock, microtext and MRZ are kept.

type VehicleKind = "vehicle" | "truck";

const KIND_STYLE: Record<VehicleKind, { header: string; ink: string; accent: string; band: string; letter: string; en: string; fr: string }> = {
  vehicle: { header: "#064e4a", ink: "#ffffff", accent: "#5eead4", band: "#0f766e", letter: "V", en: "VEHICLE ACCESS", fr: "ACCÈS VÉHICULE" },
  truck: { header: "#f59e0b", ink: "#111111", accent: "#111111", band: "#111111", letter: "T", en: "HEAVY VEHICLE · TRUCK", fr: "POIDS LOURD · CAMION" },
};

function VehicleIcon({ type, kind, className }: { type: string | null | undefined; kind: VehicleKind; className?: string }) {
  const t = type ?? (kind === "truck" ? "truck" : "car");
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (t === "motorcycle") return <svg viewBox="0 0 32 20" className={className} aria-hidden><circle cx="6" cy="14" r="4" {...common} /><circle cx="26" cy="14" r="4" {...common} /><path d="M6 14l6-7h6l3 4h-9M18 7l2-3h3M21 11l5 3" {...common} /></svg>;
  if (t === "bus") return <svg viewBox="0 0 32 20" className={className} aria-hidden><rect x="2" y="3" width="28" height="12" rx="2" {...common} /><path d="M2 9h28M8 3v6M14 3v6M20 3v6M26 3v6" {...common} /><circle cx="8" cy="16.5" r="2" {...common} /><circle cx="24" cy="16.5" r="2" {...common} /></svg>;
  if (t === "tanker") return <svg viewBox="0 0 32 20" className={className} aria-hidden><rect x="1" y="5" width="20" height="9" rx="4.5" {...common} /><path d="M21 14V7h5l4 4v3z" {...common} /><circle cx="6" cy="16.5" r="2" {...common} /><circle cx="14" cy="16.5" r="2" {...common} /><circle cx="26" cy="16.5" r="2" {...common} /></svg>;
  if (t === "truck" || t === "tractor_trailer" || kind === "truck") return <svg viewBox="0 0 32 20" className={className} aria-hidden><rect x="1" y="3" width="19" height="11" {...common} /><path d="M20 14V6h6l4 4v4z M22 7v3h5" {...common} /><circle cx="6" cy="16.5" r="2" {...common} /><circle cx="12" cy="16.5" r="2" {...common} /><circle cx="25" cy="16.5" r="2" {...common} /></svg>;
  if (t === "van" || t === "pickup") return <svg viewBox="0 0 32 20" className={className} aria-hidden><path d="M2 14V5h17l6 4h4v5z M19 5v4h6" {...common} /><circle cx="8" cy="15.5" r="2.5" {...common} /><circle cx="24" cy="15.5" r="2.5" {...common} /></svg>;
  return <svg viewBox="0 0 32 20" className={className} aria-hidden><path d="M2 14v-4l4-1 4-5h10l5 5 5 1v4z" {...common} /><circle cx="9" cy="15" r="2.5" {...common} /><circle cx="24" cy="15" r="2.5" {...common} /></svg>;
}

/** Seeded tyre-tread / chevron pattern: a different background family from the person card's rosette. */
function TreadPattern({ seed, tone }: { seed: string; tone: string }) {
  let n = 2166136261;
  for (const ch of seed) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  const pitch = 14 + (n & 7);
  const skew = 6 + ((n >>> 3) & 7);
  const rows = Math.ceil(520 / pitch);
  const lines: string[] = [];
  for (let r = 0; r < rows; r += 1) {
    const y = r * pitch;
    const off = ((n >>> (r % 24)) & 15) - 7;
    lines.push(`M0 ${y + skew} L${100 + off} ${y} L${200 + off} ${y + skew} L${300 + off} ${y} L400 ${y + skew}`);
  }
  return (
    <svg viewBox="0 0 400 520" className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.10]" preserveAspectRatio="xMidYMid slice" aria-hidden style={{ color: tone }}>
      {lines.map((d, i) => <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth={i % 3 === 0 ? 1.1 : 0.45} />)}
    </svg>
  );
}

function HazardStripe({ className = "h-2" }: { className?: string }) {
  return <div className={className} aria-hidden style={{ background: "repeating-linear-gradient(135deg,#111 0 10px,#f59e0b 10px 20px)" }} />;
}

function PlateHero({ plate, kind, lang, check, reference }: { plate: string | null; kind: VehicleKind; lang: Lang; check?: string | null; reference: string }) {
  const shown = plate || "— — —";
  return (
    <div className="relative mx-3 mt-3">
      <p className="pad-k">{tx(lang, "Registration plate", "Plaque d'immatriculation")}</p>
      <div className={`relative mt-1 flex items-stretch overflow-hidden rounded-lg border-[3px] border-[#07131c] ${kind === "truck" ? "bg-[#FCD116]" : "bg-white"}`} data-testid="plate-hero">
        <div className="pointer-events-none absolute inset-0 text-[#007A5E] opacity-[0.22]" aria-hidden>
          <Guilloche seed={`${reference}-plate-${shown}`} />
        </div>
        <p className="pointer-events-none absolute inset-x-12 bottom-0 overflow-hidden whitespace-nowrap font-mono text-[0.36rem] tracking-[0.22em] text-[#07131c]/40" aria-hidden>
          {Array.from({ length: 8 }, () => `${shown} ${reference}`).join(" · ")}
        </p>
        <div className="holo-sheen pointer-events-none absolute inset-0 opacity-50 mix-blend-soft-light" aria-hidden />
        <div className="relative z-[1] flex w-9 shrink-0 flex-col items-center justify-center bg-[#007A5E] py-1 text-[0.55rem] font-bold leading-none text-white">
          <span className="mb-0.5 text-[#FCD116]">★</span>CMR
          {check ? <span className="mt-1 font-mono text-[0.5rem] tracking-widest text-[#FCD116]" data-testid="plate-check">{check}</span> : null}
        </div>
        <p className="relative z-[1] flex-1 px-2 py-1 text-center font-mono text-[2.35rem] font-black leading-none tracking-[0.08em] text-[#07131c]" style={{ fontVariantNumeric: "tabular-nums" }}>
          {shown}
        </p>
      </div>
    </div>
  );
}

function Spec({ k, v, wide }: { k: string; v: string | null | undefined; wide?: boolean }) {
  if (!v) return null;
  return (
    <div className={wide ? "col-span-2" : ""}>
      <dt className="pad-k">{k}</dt>
      <dd className="font-semibold leading-tight break-words">{v}</dd>
    </div>
  );
}


/** Left-side class chip on the Wouri photo band, same on person, vehicle and truck fronts. */
function PhotoBandClass({ letter, tone, nameEn, nameFr, lang }: { letter: string; tone: string; nameEn: string; nameFr: string; lang: Lang }) {
  return (
    <div className="relative flex h-full items-center gap-2 px-2">
      <div className="flex items-center gap-1.5 rounded-md bg-white/75 py-1 pl-1 pr-2 backdrop-blur-[1px]" data-testid="class-chip-front">
        <span className="flex h-10 w-10 items-center justify-center rounded-md font-display text-2xl" style={{ background: tone }} aria-label={tx(lang, `Access class ${letter}`, `Classe d'accès ${letter}`)}>
          <span className="ovi-ink-light">{letter}</span>
        </span>
        <span className="text-[0.62rem] font-semibold uppercase leading-tight text-[#0a2844]">{tx(lang, "Class", "Classe")}<br />{tx(lang, nameEn, nameFr)}</span>
      </div>
    </div>
  );
}

function VehicleCardFront({ ticket, photo, lang, kind }: { ticket: TicketDto; photo?: string | null; lang: Lang; kind: VehicleKind }) {
  const now = useNow();
  const state = ticketStatus(ticket, now);
  const st = KIND_STYLE[kind];
  const kit = verifyKit(ticket.reference);
  const control = ticket.control || kit.control;
  const category = lang === "fr" ? ticket.categoryFr : ticket.categoryEn;
  const item = lang === "fr" ? ticket.itemFr : ticket.itemEn;
  const payload = ticket.qrPayload || ticket.reference;
  const makeModel = [ticket.vehicleMake, ticket.vehicleModel].filter(Boolean).join(" ");
  const zones = (lang === "fr" && ticket.zonesFr?.length ? ticket.zonesFr : ticket.zones) ?? [];
  return (
    <article className="pad-card relative w-full overflow-hidden rounded-[18px] border-2 text-[#07131c] shadow-quiet" style={{ borderColor: st.header, background: kind === "truck" ? "linear-gradient(172deg, #fff8e6 0%, #fffdf4 40%, #fdf0dc 75%, #fff4ec 100%)" : "linear-gradient(172deg, #ecfbf7 0%, #f8fffd 40%, #eef6ff 75%, #f3fbef 100%)" }} aria-label={kind === "truck" ? tx(lang, "Truck access card", "Carte d'accès poids lourd") : tx(lang, "Vehicle access card", "Carte d'accès véhicule")} data-card-kind={kind}>
      <TreadPattern seed={ticket.reference} tone={kind === "truck" ? "#92400e" : "#0f766e"} />
      <CardAtmosphere />
      <SecurityThread className="top-0 bottom-0" />
      <SideSerial reference={ticket.reference} className="top-[46%]" />
      <header className="holo-sheen relative flex items-center gap-2.5 px-3 py-2.5" style={{ background: st.header, color: st.ink }}>
        <img src="/brand/pad-logo.png" alt="Port Autonome de Douala" className="h-10 w-10 shrink-0 rounded bg-white object-contain p-0.5" width="40" height="40" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-[0.5rem] font-semibold tracking-[0.12em]" style={{ color: kind === "truck" ? "#111" : "#FCD116" }}>RÉPUBLIQUE DU CAMEROUN · PAIX – TRAVAIL – PATRIE</p>
          <p className="font-display text-[0.95rem]">Port Autonome de Douala</p>
          <p className="text-[0.56rem] font-bold tracking-[0.1em]">PAD SMART ACCESS · {tx(lang, "VEHICLE PASS", "LAISSEZ-PASSER VÉHICULE")}</p>
        </div>
        <img src="/brand/dps-shield.png" alt="" className="h-10 w-10 shrink-0 object-contain" width="40" height="40" />
        <span className="foil-line absolute inset-x-0 bottom-0 h-[3px]" aria-hidden />
      </header>
      {kind === "truck" ? <HazardStripe /> : <div className="flex h-1" aria-hidden><span className="flex-1 bg-[#007A5E]" /><span className="flex-1 bg-[#CE1126]" /><span className="flex-1 bg-[#FCD116]" /></div>}

      {/* Class banner: big letter + icon, readable from a distance */}
      <div className="relative flex items-center gap-3 px-3 py-2" style={{ background: st.band, color: kind === "truck" ? "#f59e0b" : "#ffffff" }}>
        <span className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-lg leading-none" style={{ background: kind === "truck" ? "#f59e0b" : "#ffffff", color: kind === "truck" ? "#111" : st.header }} aria-label={tx(lang, `Access class ${st.letter}`, `Classe d'accès ${st.letter}`)} data-testid="class-badge">
          <span className="text-[0.5rem] font-black tracking-[0.16em]">{tx(lang, "CLASS", "CLASSE")}</span>
          <span className="font-display text-[2.05rem]"><span className={kind === "truck" ? "" : "ovi-ink"}>{st.letter}</span></span>
        </span>
        <VehicleIcon type={ticket.vehicleType} kind={kind} className="h-11 w-16 shrink-0" />
        <div className="min-w-0 leading-tight">
          <p className="font-display text-[1.15rem] font-bold tracking-wide">{tx(lang, st.en, st.fr)}</p>
          <p className="text-xs font-semibold opacity-90">{vehicleTypeLabel(ticket.vehicleType, lang) || category}</p>
        </div>
      </div>

      <div className="relative flex items-center justify-between gap-2 px-3 py-1.5 text-white" style={{ background: state.tone }}>
        <p className="text-sm font-bold tracking-wide" data-testid="ticket-status" data-status={state.key}>{tx(lang, state.en, state.fr)}</p>
        <p className="flex items-center gap-1.5 font-mono text-xs tabular-nums"><span className="pad-live-dot" aria-hidden />{tx(lang, "LIVE", "DIRECT")} {clock(now)}</p>
      </div>
      {visibleWatermark(ticket.watermark) ? (
        <p className="relative bg-[#FCD116] px-3 py-1.5 text-center text-xs font-bold text-[#07131c]">{visibleWatermark(ticket.watermark)}. {tx(lang, "Not valid for port access.", "Non valable pour l'accès au port.")}</p>
      ) : null}

      <PlateHero plate={ticket.vehiclePlate} kind={kind} lang={lang} check={ticket.plateCheck} reference={ticket.reference} />

      <dl className="relative mx-3 mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[0.8rem]">
        <Spec k={tx(lang, "Access", "Accès")} v={item !== category ? `${category} · ${item}` : category} wide />
        <Spec k={tx(lang, "Make / model", "Marque / modèle")} v={makeModel} />
        <Spec k={tx(lang, "Colour", "Couleur")} v={ticket.vehicleColour} />
        {kind === "truck" ? <Spec k={tx(lang, "Axles", "Essieux")} v={ticket.vehicleAxles != null ? String(ticket.vehicleAxles) : null} /> : null}
        <Spec k={tx(lang, "Gross weight", "Poids total")} v={formatMass(ticket.vehicleGrossKg, lang)} />
        <Spec k={tx(lang, "Length", "Longueur")} v={formatLength(ticket.vehicleLengthM, lang)} />
        <Spec k={tx(lang, "Company", "Société")} v={ticket.companyName} />
        <Spec k={kind === "truck" ? tx(lang, "Cargo", "Cargaison") : tx(lang, "Purpose", "Motif")} v={ticket.cargo} wide />
        <Spec k={tx(lang, "Gates / zones", "Postes / zones")} v={zones.length ? zones.join(" · ") : tx(lang, "Assigned by the port", "Désignés par le port")} wide />
      </dl>

      <WouriPhotoBand className="mx-3 mt-2.5 h-[4.5rem]" tint={kind === "truck" ? "#f8ead0" : "#e9f3ee"} imgClassName="absolute right-[-2%] top-[-26%] h-[152%] w-auto max-w-none">
        {kind === "truck"
          ? <PhotoBandClass letter="T" tone="#b45309" nameEn="Truck" nameFr="Camion" lang={lang} />
          : <PhotoBandClass letter="V" tone="#087e80" nameEn="Vehicle" nameFr="Véhicule" lang={lang} />}
      </WouriPhotoBand>

      {/* Driver: secondary */}
      <div className="relative mx-3 mt-2.5 flex items-center gap-2.5 rounded-lg border border-[#07131c]/15 bg-white/85 p-2">
        <DiffractivePatch className="absolute bottom-0.5 left-10 z-10 h-7 w-6" />
        <GhostPortrait photo={photo} className="absolute right-2 top-1 h-14 w-12" />
        <div className="holo-rim shrink-0 rounded-lg p-[2px]">
          <div className="h-14 w-12 overflow-hidden rounded-md bg-[#eef2f5]">
            {photo ? <img src={photo} alt={tx(lang, "Driver photograph", "Photo du conducteur")} className="h-full w-full object-cover" /> : (
              <svg viewBox="0 0 24 24" className="m-auto mt-3 h-8 w-8 text-[#536779]" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
            )}
          </div>
        </div>
        <div className="min-w-0 text-xs">
          <p className="pad-k">{tx(lang, "Driver", "Conducteur")}</p>
          <p className="font-semibold leading-tight text-[#0a2844] break-words">{ticket.holderName}</p>
          {ticket.idMasked ? <p className="font-mono text-[0.7rem] text-[#536779]">{documentKind(ticket.idType, lang)} {ticket.idMasked}</p> : null}
        </div>
      </div>

      <div className="relative mx-3 mt-2.5 grid grid-cols-3 overflow-hidden rounded-lg text-white">
        <DateCell tone={kind === "truck" ? "#111111" : "#064e4a"} label={tx(lang, "ISSUED", "ÉMIS LE")} value={doualaLabel(ticket.issuedAt)} seed={`${ticket.reference}-i`} />
        <DateCell tone="#007A5E" label={tx(lang, "VALID FROM", "VALABLE DU")} value={doualaLabel(ticket.startsAt)} seed={`${ticket.reference}-f`} />
        <DateCell tone="#CE1126" label={tx(lang, "EXPIRES", "EXPIRE LE")} value={doualaLabel(ticket.expiresAt)} seed={`${ticket.reference}-t`} />
      </div>

      <div className="relative mt-2.5 grid grid-cols-[1fr_8rem] items-center gap-3 px-3">
        <div className="min-w-0 space-y-2">
          <div>
            <p className="pad-k">{tx(lang, "Ticket number", "N° du titre")}</p>
            <p className="whitespace-nowrap font-mono text-[0.8rem] font-bold" style={{ color: kind === "truck" ? "#92400e" : "#0f766e" }}>{ticket.reference}</p>
          </div>
          <div>
            <p className="pad-k">{tx(lang, "Security code", "Code de sécurité")}</p>
            <div className="mt-0.5 grid grid-cols-6 gap-0.5">
              {control.split("").map((c, i) => <span key={i} className="holo-window flex h-7 items-center justify-center rounded font-mono text-sm font-bold">{c}</span>)}
            </div>
          </div>
          <div className="flex items-start gap-1">
            <FoilSeal seal={ticket.seal} lang={lang} tone={kind === "truck" ? "#3b2405" : "#053b38"} />
            <OfficialStamp issuedAt={ticket.issuedAt} lang={lang} tone={kind === "truck" ? "#1d3f8f" : "#b3122a"} className="-ml-3 mt-1 h-[5.5rem] w-[5.5rem] shrink-0 rotate-[-14deg] opacity-90 mix-blend-multiply" />
          </div>
        </div>
        <div className="holo-rim rounded-xl p-[3px]">
          <div className="rounded-[10px] bg-white p-1.5"><StyledQr value={payload} /></div>
        </div>
      </div>

      <div className="relative mt-2.5 flex items-center justify-between gap-2 border-t border-dashed border-[#0a2844]/25 px-3 py-2 text-xs">
        <span><span className="pad-k mr-1">{tx(lang, "Paid", "Payé")}</span><strong className="tabular-nums">{new Intl.NumberFormat("fr-FR").format(ticket.amount)} FCFA</strong></span>
        <span className="flex items-center gap-1.5">
          <img src={ticket.method === "mtn" ? "/brand/mtn.svg" : "/brand/orange-money.svg"} alt="" className="h-4 w-auto" width="24" height="16" />
          <span className="font-mono">{ticket.paymentReference}</span>
        </span>
      </div>
      <Microtext text={`PAD VEHICLE ${ticket.vehiclePlate ?? ""} ${ticket.reference} ${control} DOUALA PORT SECURITY`} />
      {kind === "truck" ? <HazardStripe className="h-3" /> : (
        <div className="relative flex justify-between px-3 py-1 text-[#5eead4]" style={{ background: st.header }} aria-hidden>
          {TRADITION.slice(0, 8).map((m) => <Mark key={m.name} d={m.d} className="h-3.5 w-3.5" />)}
        </div>
      )}
    </article>
  );
}

function VehicleCardBack({ ticket, lang, kind }: { ticket: TicketDto; lang: Lang; kind: VehicleKind }) {
  const st = KIND_STYLE[kind];
  const kit = verifyKit(ticket.reference);
  const control = ticket.control || kit.control;
  const [l1] = mrz(ticket, control);
  const d = new Date(ticket.expiresAt);
  const ymd = Number.isNaN(d.getTime()) ? "000000" : d.toISOString().slice(2, 10).replace(/-/g, "");
  const l2 = `VH<${(ticket.vehiclePlate ?? "").replace(/[^A-Z0-9]/gi, "").toUpperCase()}<<${ymd}<${ticket.vehicleAxles ?? 0}AX<${Math.round((ticket.vehicleGrossKg ?? 0) / 100)}`.padEnd(36, "<").slice(0, 36);
  const zones = (lang === "fr" && ticket.zonesFr?.length ? ticket.zonesFr : ticket.zones) ?? [];
  const vr = validityRule(ticket);
  const signature = useCardSignature();
  const rules: [string, string][] = kind === "truck"
    ? [
        ["Valid only for the vehicle with the plate on the front, driven by the named driver.", "Valable uniquement pour le véhicule dont la plaque figure au recto, conduit par le conducteur nommé."],
        ["Stop at the gate: show this card, the driving licence and the cargo documents.", "Arrêt au poste : présentez cette carte, le permis de conduire et les documents de la cargaison."],
        [vr.en, vr.fr],
        ["The declared gross weight and axle count may be checked at the weighbridge.", "Le poids total et le nombre d'essieux déclarés peuvent être contrôlés au pont-bascule."],
        ["Use only the gates and zones printed on this card. Follow the port's traffic signs and speed limits.", "N'utilisez que les postes et zones indiqués. Respectez la signalisation et les limites de vitesse du port."],
        ["A screenshot is not enough: the agent scans the code live.", "Une capture d'écran ne suffit pas : l'agent scanne le code en direct."],
      ]
    : [
        ["Valid only for the vehicle with the plate on the front, driven by the named driver.", "Valable uniquement pour le véhicule dont la plaque figure au recto, conduit par le conducteur nommé."],
        ["Stop at the gate and show this card with the driver's ID or licence.", "Arrêtez-vous au poste et présentez cette carte avec la pièce ou le permis du conducteur."],
        [vr.en, vr.fr],
        ["Use only the gates and zones printed on this card. Follow the port's traffic signs and speed limits.", "N'utilisez que les postes et zones indiqués. Respectez la signalisation et les limites de vitesse du port."],
        ["A screenshot is not enough: the agent scans the code live.", "Une capture d'écran ne suffit pas : l'agent scanne le code en direct."],
        ["Lost or stolen? Call the port so the card can be cancelled.", "Perdue ou volée ? Appelez le port pour l'annuler."],
      ];
  return (
    <article className="pad-card relative w-full overflow-hidden rounded-[18px] border-2 bg-white text-[#07131c] shadow-quiet" style={{ borderColor: st.header }} aria-label={tx(lang, "Back of the vehicle card", "Verso de la carte véhicule")} data-card-kind={kind}>
      <TreadPattern seed={`${ticket.reference}-back`} tone={kind === "truck" ? "#92400e" : "#0f766e"} />
      <HoloEmblems opacity={0.22} />
      <SecurityThread className="top-0 bottom-0" />
      <div className="relative flex items-center justify-between px-3 py-2" style={{ background: st.header, color: st.ink }}>
        <p className="flex items-center gap-2 font-display text-sm"><VehicleIcon type={ticket.vehicleType} kind={kind} className="h-5 w-8" />{tx(lang, "Vehicle conditions", "Conditions véhicule")}</p>
        <p className="font-mono text-[0.65rem] font-bold">{ticket.vehiclePlate ?? ticket.reference}</p>
      </div>
      {kind === "truck" ? <HazardStripe /> : <div className="flex h-1" aria-hidden><span className="flex-1 bg-[#007A5E]" /><span className="flex-1 bg-[#CE1126]" /><span className="flex-1 bg-[#FCD116]" /></div>}
      <RuleList rules={rules} badge={{ background: kind === "truck" ? "#111" : st.header, color: kind === "truck" ? "#f59e0b" : "#fff" }} />
      <div className="relative mx-3 rounded-lg border border-[#0a2844]/20 bg-white/85 p-2.5 text-xs">
        <p className="pad-k">{tx(lang, "Accepted at", "Accepté aux postes")}</p>
        <p className="mt-0.5 font-semibold text-[#0a2844]">{zones.length ? zones.join(" · ") : tx(lang, "Checkpoints assigned by the port", "Postes désignés par le port")}</p>
        <div className="mt-2"><ClassChip letter={st.letter} tone={kind === "truck" ? "#f59e0b" : st.band} ink={kind === "truck" ? "#111" : "#fff"} en={kind === "truck" ? "Truck" : "Vehicle"} fr={kind === "truck" ? "Camion" : "Véhicule"} lang={lang} /></div>
        <dl className="mt-2 grid grid-cols-3 gap-2">
          <Spec k={tx(lang, "Entry type", "Type d'entrée")} v={entryLabel(ticket, lang)} />
          <Spec k={tx(lang, "Type", "Type")} v={vehicleTypeLabel(ticket.vehicleType, lang) || (kind === "truck" ? tx(lang, "Heavy vehicle", "Poids lourd") : tx(lang, "Vehicle", "Véhicule"))} />
          <Spec k={tx(lang, "Gross weight", "Poids total")} v={formatMass(ticket.vehicleGrossKg, lang) || "—"} />
        </dl>
      </div>
      <div className="relative mx-3 mt-2 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-[#f0f5f8] p-2"><p className="pad-k">{tx(lang, "Help line", "Assistance")}</p><p className="font-semibold">(+237) 233 420 133</p></div>
        <div className="rounded-lg bg-[#f0f5f8] p-2"><p className="pad-k">{tx(lang, "Check a card", "Vérifier une carte")}</p><p className="font-semibold break-all">{typeof window === "undefined" ? "/verify" : `${window.location.host}/verify`}</p></div>
      </div>
      <p className="relative mx-3 mt-2 text-[0.64rem] leading-snug text-[#536779]">
        {tx(lang,
          "Security features: signed QR bound to the plate and the validity dates, keyed security code, authenticity seal, live clock, holographic plate overlay, microtext with the plate, and a vehicle MRZ line. The agent verifies the QR on the server, not the picture alone.",
          "Sécurité : QR signé lié à la plaque et aux dates de validité, code de sécurité à clé, sceau d'authenticité, horloge en direct, hologramme sur la plaque, microtexte avec la plaque et ligne MRZ véhicule. L'agent vérifie le QR sur le serveur, pas seulement l'image.")}
      </p>
      <div className="relative mx-3 mt-2 flex items-center gap-2">
        <FoilSeal seal={ticket.seal} lang={lang} size="4.25rem" tone={kind === "truck" ? "#3b2405" : "#053b38"} />
        <p className="text-[0.6rem] leading-snug text-[#536779]">{tx(lang, "The foil seal shifts colour as the card moves. The agent's scanner shows the same seal code.", "Le sceau métallisé change de couleur quand la carte bouge. Le scanner de l'agent affiche le même code de sceau.")}</p>
      </div>
      <AuthoritySignature issuedAt={ticket.issuedAt} lang={lang} stampTone={kind === "truck" ? "#1d3f8f" : "#b3122a"} signature={signature} />
      <div className="relative mt-3 bg-[#f4f1ea] px-3 py-2 font-mono text-[0.68rem] leading-tight tracking-[0.12em] text-[#07131c]" aria-label={tx(lang, "Machine readable line", "Ligne lisible par machine")}>
        <p className="overflow-hidden whitespace-nowrap">{l1}</p>
        <p className="overflow-hidden whitespace-nowrap">{l2}</p>
      </div>
      <Microtext text={`RÉPUBLIQUE DU CAMEROUN PAIX TRAVAIL PATRIE ${ticket.vehiclePlate ?? ""} ${ticket.reference}`} />
      {kind === "truck" ? <HazardStripe className="h-3" /> : null}
    </article>
  );
}
