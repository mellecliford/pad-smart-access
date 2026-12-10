import { useEffect, useId, useState, type ReactNode } from "react";
import { getCardSignature } from "@/lib/pad/api";
import { tx, type Lang } from "@/components/pad/lang";

/**
 * Visible security-document features for the digital access card.
 * Modelled on ID-card practice (PRADO glossary, AAMVA DL/ID guidelines):
 * an inked official stamp that overlaps the data area, a hot-stamped foil seal,
 * a diffractive (DOVID) patch on the portrait, a windowed security thread,
 * a repeating holographic emblem laminate, optically variable ink, rainbow
 * (iris) background printing, a ghost portrait and a red serial number.
 */

function safeId(raw: string) {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "");
}

function doualaDate(iso: string) {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const d = new Date(t + 3600000);
  return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;
}

/** Inked circular port / DPS rubber stamp with slightly worn ink. */
export function OfficialStamp({
  issuedAt, lang, tone = "#b3122a", className = "", label,
}: { issuedAt: string; lang: Lang; tone?: string; className?: string; label?: string }) {
  const id = safeId(useId());
  const ring = `M60 60 m-44 0 a44 44 0 1 1 88 0 a44 44 0 1 1 -88 0`;
  const lower = label ?? tx(lang, "CONTRÔLÉ · CHECKED", "CONTRÔLÉ · VÉRIFIÉ");
  return (
    <svg viewBox="0 0 120 120" className={`pointer-events-none ${className}`} data-testid="official-stamp" role="img" aria-label={tx(lang, "Official stamp of Douala Port Security", "Cachet officiel de la Sûreté du Port de Douala")}>
      <defs>
        <path id={`${id}-ring`} d={ring} />
        <filter id={`${id}-ink`} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.5 1.62" result="holes" />
          <feComposite in="SourceGraphic" in2="holes" operator="in" result="worn" />
          <feTurbulence type="turbulence" baseFrequency="0.04" numOctaves="1" seed="3" result="w" />
          <feDisplacementMap in="worn" in2="w" scale="1.6" />
        </filter>
      </defs>
      <g filter={`url(#${id}-ink)`} fill={tone} stroke={tone}>
        <circle cx="60" cy="60" r="56" fill="none" strokeWidth="3.4" />
        <circle cx="60" cy="60" r="51" fill="none" strokeWidth="1" />
        <circle cx="60" cy="60" r="35" fill="none" strokeWidth="1.6" />
        <text fontSize="8.6" fontWeight="800" letterSpacing="1.15" stroke="none" fontFamily="Arial, Helvetica, sans-serif">
          <textPath href={`#${id}-ring`} startOffset="0">PORT AUTONOME DE DOUALA ★ SÛRETÉ PORTUAIRE ★</textPath>
        </text>
        <path d="M60 30l2.4 5 5.5.6-4.1 3.7 1.2 5.4L60 42l-5 2.7 1.2-5.4-4.1-3.7 5.5-.6z" stroke="none" />
        <text x="60" y="61" textAnchor="middle" fontSize="17" fontWeight="900" stroke="none" fontFamily="Arial, Helvetica, sans-serif" letterSpacing="1">DPS</text>
        <rect x="31" y="65" width="58" height="11" fill="none" strokeWidth="1" />
        <text x="60" y="73.6" textAnchor="middle" fontSize="7.6" fontWeight="800" stroke="none" fontFamily="ui-monospace, monospace">{doualaDate(issuedAt)}</text>
        <text x="60" y="85" textAnchor="middle" fontSize="5.4" fontWeight="800" stroke="none" fontFamily="Arial, Helvetica, sans-serif" letterSpacing="0.6">{lower}</text>
      </g>
    </svg>
  );
}

function starburst(points: number, outer: number, inner: number) {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / points - Math.PI / 2;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(2)}% ${(50 + r * Math.sin(a)).toFixed(2)}%`);
  }
  return `polygon(${pts.join(",")})`;
}
const BURST = starburst(28, 50, 44);

/** Hot-stamped holographic foil seal with a server-derived code. */
export function FoilSeal({ seal, lang, size = "5.25rem", tone = "#0a2844" }: { seal?: string | null; lang: Lang; size?: string; tone?: string }) {
  const code = seal && seal.length === 8 ? `${seal.slice(0, 4)}-${seal.slice(4)}` : seal ?? "";
  return (
    <div className="relative flex shrink-0 flex-col items-center" data-testid="foil-seal">
      <div className="relative" style={{ width: size, height: size }}>
        <div className="holo-rim absolute inset-0 shadow-[0_1px_3px_rgba(0,0,0,0.35)]" style={{ clipPath: BURST }} aria-hidden />
        <div className="holo-kine absolute inset-0 opacity-70 mix-blend-overlay" style={{ clipPath: BURST }} aria-hidden />
        <div className="holo-sheet absolute inset-[11%] rounded-full border border-white/70" aria-hidden />
        <svg viewBox="0 0 100 100" className="absolute inset-[11%] h-[78%] w-[78%]" aria-hidden style={{ color: tone }}>
          {Array.from({ length: 12 }, (_, i) => (
            <ellipse key={i} cx="50" cy="50" rx="44" ry="17" fill="none" stroke="currentColor" strokeWidth="0.45" opacity="0.55" transform={`rotate(${i * 15} 50 50)`} />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-none" style={{ color: tone }}>
          <span className="text-[0.42rem] font-bold tracking-[0.18em]">★ CMR ★</span>
          <span className="font-display text-[1.05rem] font-black tracking-wide">PAD</span>
          <span className="text-[0.42rem] font-bold tracking-[0.14em]">DPS</span>
        </div>
      </div>
      <p className="mt-0.5 text-center text-[0.45rem] font-bold uppercase tracking-[0.12em]" style={{ color: tone }}>{tx(lang, "Authenticity seal", "Sceau d'authenticité")}</p>
      {code ? <p className="font-mono text-[0.62rem] font-bold tracking-widest" style={{ color: tone }} data-testid="seal-code">{code}</p> : null}
    </div>
  );
}

/** Diffractive OVD patch that overlaps the portrait corner (photo substitution barrier). */
export function DiffractivePatch({ className = "" }: { className?: string }) {
  const shield = "polygon(50% 0, 100% 14%, 94% 66%, 50% 100%, 6% 66%, 0 14%)";
  return (
    <div className={`pointer-events-none ${className}`} aria-hidden data-testid="dovid-patch">
      <div className="holo-sheet relative h-full w-full shadow-[0_1px_2px_rgba(0,0,0,0.35)]" style={{ clipPath: shield }}>
        <div className="holo-kine absolute inset-0 opacity-80" />
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none text-[#0a2844]/80">
          <span className="text-[0.55rem]">★</span>
          <span className="text-[0.42rem] font-black tracking-wider">PAD</span>
        </div>
      </div>
    </div>
  );
}

/** Windowed holographic security thread down the left margin. */
export function SecurityThread({ className = "" }: { className?: string }) {
  return (
    <div className={`pointer-events-none absolute left-[3px] w-[7px] overflow-hidden rounded-full ${className}`} aria-hidden data-testid="security-thread">
      <div className="holo-rim absolute inset-0" />
      <div className="absolute inset-0" style={{ background: "repeating-linear-gradient(180deg, transparent 0 26px, rgba(255,255,255,0.85) 26px 34px)" }} />
      <p className="absolute inset-0 overflow-hidden whitespace-nowrap text-center font-mono text-[5px] font-bold leading-[7px] tracking-[0.2em] text-[#0a2844]/70" style={{ writingMode: "vertical-rl" }}>
        {Array.from({ length: 20 }, () => "PAD★DPS★CMR").join("★")}
      </p>
    </div>
  );
}

/** Repeating holographic emblem laminate (rainbow stars and Wouri waves). */
export function HoloEmblems({ opacity = 0.34 }: { opacity?: number }) {
  return <div className="holo-emblems pointer-events-none absolute inset-0" style={{ opacity }} aria-hidden data-testid="holo-emblems" />;
}

/** Red serial number printed vertically in the right margin. */
export function SideSerial({ reference, className = "" }: { reference: string; className?: string }) {
  return (
    <p className={`pointer-events-none absolute right-[2px] font-mono text-[0.5rem] font-bold tracking-[0.25em] text-[#CE1126]/80 ${className}`} style={{ writingMode: "vertical-rl" }} aria-hidden data-testid="side-serial">
      N° {reference}
    </p>
  );
}

/** Ghost (secondary) portrait behind the personal data. */
export function GhostPortrait({ photo, className = "" }: { photo?: string | null; className?: string }) {
  return (
    <div className={`pointer-events-none overflow-hidden ${className}`} aria-hidden data-testid="ghost-portrait">
      {photo ? (
        <img src={photo} alt="" className="h-full w-full object-cover opacity-[0.16] grayscale" />
      ) : (
        <svg viewBox="0 0 24 24" className="h-full w-full text-[#0a2844] opacity-[0.07]" fill="currentColor"><circle cx="12" cy="8" r="4.5" /><path d="M3 23c1.5-5 5-7.5 9-7.5s7.5 2.5 9 7.5z" /></svg>
      )}
    </div>
  );
}

/** Photographic Wouri Mbéatoè band, clearly visible, with a caption in microprint. */
export function WouriPhotoBand({ className = "", tint = "#f6efe0", imgClassName = "absolute left-1/2 top-[-28%] h-[156%] w-auto max-w-none -translate-x-1/2", children }: { className?: string; tint?: string; imgClassName?: string; children?: ReactNode }) {
  return (
    <div className={`relative overflow-hidden rounded-lg border border-[#0a2844]/15 ${className}`} style={{ background: tint }} data-testid="wouri-photo-band">
      <img
        src="/brand/mbeatoe-prawn.jpg"
        alt=""
        aria-hidden
        className={`pointer-events-none mix-blend-multiply ${imgClassName}`}
        style={{ filter: "contrast(1.6) saturate(1.6) brightness(0.96)", opacity: 0.95 }}
      />
      <div className="holo-sheen pointer-events-none absolute inset-0" aria-hidden />
      <p className="pointer-events-none absolute bottom-0.5 right-1.5 font-mono text-[0.36rem] font-bold tracking-[0.2em] text-[#5a3d12]/80" aria-hidden>
        MBÉATOÈ · LEPIDOPHTHALMUS TURNERANUS · WOURI · RIO DOS CAMARÕES
      </p>
      {children}
    </div>
  );
}

export type CardSignature = { name: string; titleEn: string; titleFr: string; hasImage: boolean; v: number; previewUrl?: string | null };

export const DEFAULT_SIGNATURE: CardSignature = { name: "", titleEn: "Head of Douala Port Security", titleFr: "Chef de la Sûreté du Port de Douala", hasImage: false, v: 0 };

let signatureCache: CardSignature | null = null;

/** Signature details and image flag for the card back; fetched once per page load, default on failure. */
export function useCardSignature(): CardSignature {
  const [sig, setSig] = useState<CardSignature>(signatureCache ?? DEFAULT_SIGNATURE);
  useEffect(() => {
    if (signatureCache) return;
    let live = true;
    getCardSignature()
      .then((s) => { signatureCache = s; if (live) setSig(s); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  return sig;
}

/** Forget the cached signature (after an admin saves a new one). */
export function resetCardSignatureCache() {
  signatureCache = null;
}

/**
 * Signature of the issuing authority with the official stamp beside it.
 * The signature lives in a fixed box (h-11 w-40, overflow hidden, object-contain) so an uploaded scan
 * can never grow past its space or reach the stamp. The scan is multiplied onto the card so white paper disappears.
 */
export function AuthoritySignature({
  issuedAt, lang, tone = "#0a2844", stampTone = "#b3122a", signature = DEFAULT_SIGNATURE,
}: { issuedAt: string; lang: Lang; tone?: string; stampTone?: string; signature?: CardSignature }) {
  const src = signature.previewUrl ?? (signature.hasImage ? `/api/card-signature?v=${signature.v}` : null);
  const title = lang === "fr" ? signature.titleFr : signature.titleEn;
  return (
    <div className="relative mx-3 mt-2 flex items-end justify-between gap-2 rounded-lg border border-[#0a2844]/15 bg-white/70 p-2" data-testid="authority-signature">
      <div className="min-w-0 flex-1">
        <p className="pad-k">{tx(lang, "Issuing authority", "Autorité émettrice")}</p>
        <div className="relative h-11 w-40 max-w-full overflow-hidden" data-testid="signature-box">
          {src ? (
            <img src={src} alt={tx(lang, "Signature of the issuing authority", "Signature de l'autorité émettrice")} className="absolute inset-0 h-full w-full object-contain object-left mix-blend-multiply" data-testid="signature-image" />
          ) : (
            <svg viewBox="0 0 160 40" className="h-full w-full" aria-hidden style={{ color: tone }} data-testid="signature-drawn">
              <path d="M4 30c10-18 18-24 22-16s-6 16 2 12 14-22 20-18-4 20 4 16 10-12 16-10 2 10 10 8 18-14 26-10 6 8 14 4 18-8 30-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          )}
        </div>
        <div className="border-t border-[#0a2844]/30 pt-0.5">
          {signature.name ? <p className="text-[0.68rem] font-bold leading-tight text-[#0a2844]" data-testid="signature-name">{signature.name}</p> : null}
          <p className="text-[0.62rem] font-semibold leading-tight text-[#0a2844]" data-testid="signature-title">{title}</p>
        </div>
      </div>
      <OfficialStamp issuedAt={issuedAt} lang={lang} tone={stampTone} className="-my-3 h-24 w-24 shrink-0 -rotate-12 opacity-85 mix-blend-multiply" label={tx(lang, "APPROVED · VISA", "APPROUVÉ · VISA")} />
    </div>
  );
}

/** Transparent holographic OVD stripe laid diagonally across the portrait. */
export function HoloPortraitStripe() {
  return (
    <div className="pointer-events-none absolute -left-8 top-[58%] h-7 w-[180%] -rotate-[28deg] overflow-hidden" aria-hidden data-testid="holo-portrait-stripe">
      <div className="holo-sheet absolute inset-0 opacity-60 mix-blend-multiply" />
      <div className="holo-kine absolute inset-0 opacity-70" />
      <p className="absolute inset-0 flex items-center whitespace-nowrap font-mono text-[0.4rem] font-bold tracking-[0.3em] text-[#0a2844]/60">{Array.from({ length: 8 }, () => "PAD ★ DPS ★ CMR").join(" ★ ")}</p>
    </div>
  );
}
