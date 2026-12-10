import { createHmac, timingSafeEqual } from "node:crypto";

const CTRL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Stable instant string so a signature signed and checked from the same row matches. */
export function canonicalInstant(value: Date | string): string {
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return "";
  return new Date(t).toISOString();
}

export function keyedCode(key: string, label: string, text: string, len: number): string {
  const mac = createHmac("sha256", key).update(`${label}:${text}`).digest();
  let out = "";
  for (let i = 0; i < len; i += 1) out += CTRL_ALPHABET[mac[i] % 32];
  return out;
}

export type TicketWindow = { startsAt: string; expiresAt: string; plate?: string | null };

function canonicalPlate(plate?: string | null): string {
  return (plate ?? "").replace(/[\s-]/g, "").toUpperCase();
}

function windowText(reference: string, window: TicketWindow): string {
  return `${reference}:${canonicalInstant(window.startsAt)}:${canonicalInstant(window.expiresAt)}:${canonicalPlate(window.plate)}`;
}


const PAD2 = /^PAD2\.(PAD-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4})\.([A-Z0-9]{10})$/;
const PAD3 = /^PAD3\.(PAD-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4})\.([A-Z0-9]{10})$/;

export type ParsedTicketQr =
  | { format: "pad2"; reference: string; mac: string }
  | { format: "pad3"; reference: string; mac: string }
  | { format: "plain"; reference: null; mac: null }
  | { format: "absent"; reference: null; mac: null };

export function parseTicketQr(raw: string): ParsedTicketQr {
  const t = raw.trim().toUpperCase();
  const m3 = t.match(PAD3);
  if (m3 && m3[1] && m3[2]) return { format: "pad3", reference: m3[1], mac: m3[2] };
  const m2 = t.match(PAD2);
  if (m2 && m2[1] && m2[2]) return { format: "pad2", reference: m2[1], mac: m2[2] };
  return { format: "absent", reference: null, mac: null };
}

function sameCode(expect: string, given: string): boolean {
  const a = Buffer.from(expect);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * PAD3 binds the HMAC to the ticket reference, the validity window and the plate (if any).
 * PAD2 (reference only) is still accepted so already issued tickets keep scanning.
 */
export function verifyTicketQr(
  raw: string,
  key: string,
  window?: TicketWindow,
): { reference: string | null; signature: "valid" | "invalid" | "absent" } {
  const parsed = parseTicketQr(raw);
  if (parsed.format === "absent" || parsed.format === "plain") return { reference: null, signature: "absent" };
  if (!key) return { reference: parsed.reference, signature: "invalid" };
  if (parsed.format === "pad2") {
    const expect = keyedCode(key, "qr", parsed.reference, 10);
    return { reference: parsed.reference, signature: sameCode(expect, parsed.mac) ? "valid" : "invalid" };
  }
  if (!window) return { reference: parsed.reference, signature: "invalid" };
  const expect = keyedCode(key, "qr3", windowText(parsed.reference, window), 10);
  return { reference: parsed.reference, signature: sameCode(expect, parsed.mac) ? "valid" : "invalid" };
}

/** New tickets: PAD3.<reference>.<10-char MAC bound to starts/expires/plate>. */
export function signedPayload(key: string, reference: string, window: TicketWindow): string {
  return `PAD3.${reference}.${keyedCode(key, "qr3", windowText(reference, window), 10)}`;
}

/** Legacy PAD2 payload, kept so tests and old cards can be reproduced. */
export function signedPayloadV2(key: string, reference: string): string {
  return `PAD2.${reference}.${keyedCode(key, "qr", reference, 10)}`;
}

/** Short authenticity seal printed on the card (not the secret key). */
export function authenticitySeal(key: string, reference: string, window: TicketWindow): string {
  return keyedCode(key, "seal", windowText(reference, window), 8);
}

export function formatSeal(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** Short keyed check printed on the plate itself (not the secret key). */
export function plateCheck(key: string, reference: string, plate: string | null | undefined): string {
  return keyedCode(key, "plate", `${reference}:${canonicalPlate(plate)}`, 4);
}
