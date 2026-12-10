import { z } from "zod";

/** Africa/Douala is UTC+1 year-round. */
export const DOUALA_OFFSET_MS = 60 * 60 * 1000;

export const ROLES = [
  "super_admin",
  "system_admin",
  "finance_admin",
  "finance_reviewer",
  "operations_admin",
  "security_supervisor",
  "security_agent",
  "counter_agent",
  "support_officer",
  "company_admin",
  "auditor",
] as const;

export type Role = (typeof ROLES)[number];

const ALL = ["*"] as const;

export const ROLE_PERMS: Record<string, string[]> = {
  super_admin: [...ALL],
  system_admin: [
    "portal",
    "dashboard",
    "tickets",
    "customers",
    "staff",
    "settings",
    "health",
    "audit",
    "checkpoints",
    "gates",
    "incidents",
    "support",
  ],
  finance_admin: ["portal", "dashboard", "finance", "payments", "refunds", "tickets", "audit"],
  finance_reviewer: ["portal", "dashboard", "finance", "refunds", "audit"],
  operations_admin: [
    "portal",
    "dashboard",
    "tariffs",
    "parking",
    "checkpoints",
    "gates",
    "companies",
    "tickets",
    "fleet",
  ],
  security_supervisor: ["portal", "supervisor", "checkpoints", "incidents", "tickets", "security"],
  security_agent: ["portal", "security"],
  counter_agent: ["portal", "counter"],
  support_officer: ["portal", "support", "tickets"],
  company_admin: ["portal", "company", "fleet"],
  auditor: ["portal", "audit", "finance", "tickets", "dashboard"],
};

export function can(role: string | null | undefined, perm: string): boolean {
  if (!role) return false;
  const list = ROLE_PERMS[role] ?? [];
  return list.includes("*") || list.includes(perm);
}

export const SIM_OUTCOMES = [
  "success",
  "failed",
  "pending",
  "cancelled",
  "insufficient",
  "timeout",
  "delayed",
  "duplicate_notification",
  "amount_mismatch",
  "reversal",
  "provider_unavailable",
] as const;

export type SimOutcome = (typeof SIM_OUTCOMES)[number];

export const purchaseSchema = z.object({
  tariffItemId: z.string().min(1).max(80),
  band: z.enum(["0_12", "12_24", "24_48"]).optional(),
  extraPeriods: z.number().int().min(0).max(30).optional(),
  accessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  holderName: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(8).max(20),
  idType: z.string().trim().max(40).default("none"),
  idNumber: z.string().trim().max(40).optional(),
  companyName: z.string().trim().max(120).optional(),
  employeeRef: z.string().trim().max(40).optional(),
  vehiclePlate: z.string().trim().max(16).optional(),
  photoBase64: z.string().max(2_000_000).optional(),
  photoMime: z.enum(["image/jpeg", "image/png", "image/webp"]).optional(),
  payerPhone: z.string().trim().max(20).optional(),
  method: z.enum(["mtn", "orange"]),
  term: z.enum(["day", "week", "month"]).optional(),
  idempotencyKey: z.string().min(8).max(80),
  simulationOutcome: z.enum(SIM_OUTCOMES).optional(),
  channel: z.enum(["online", "counter"]).default("online"),
});

export type PurchaseInput = z.infer<typeof purchaseSchema> & VehicleDetails;

/** Client-submitted amounts are not part of the contract. Unknown keys are stripped. */
export function parsePurchase(input: unknown): PurchaseInput {
  return purchaseSchema.merge(vehicleDetailsSchema).parse(input);
}

export type TariffItem = {
  id: string;
  /**
   * "periods": official daily / weekly / monthly prices, each stored on its own (never multiplied).
   * "flat": one daily price. "bands": hour bands (parking, bus).
   */
  pricing: "flat" | "bands" | "periods";
  amount_flat: number | null;
  band_0_12: number | null;
  band_12_24: number | null;
  band_24_48: number | null;
  extra_per_12h: number | null;
  /** Stored period prices. null = none stored. For a "periods" item, null means "price not confirmed yet". */
  price_day?: number | null;
  price_week?: number | null;
  price_month?: number | null;
  tax_bps: number | null;
  entry_mode: string;
  validity_hours: number | null;
};

export type PriceQuote = {
  base: number;
  extra: number;
  tax: number;
  total: number;
  currency: "XAF";
  assumption: string;
};

export type AccessTerm = "day" | "week" | "month";

/** Calendar days covered by a period. A month is 30 days. */
export function accessSpan(term: AccessTerm | undefined) {
  if (term === "week") return 7;
  if (term === "month") return 30;
  return 1;
}

export const PRICE_NOT_CONFIRMED_EN = "The price for this period is not confirmed yet. It cannot be bought for now.";
export const PRICE_NOT_CONFIRMED_FR = "Le prix de cette période n'est pas encore confirmé. Il ne peut pas être acheté pour le moment.";
export const DAY_ONLY_EN = "This access is sold for one day only.";
export const DAY_ONLY_FR = "Cet accès n'est vendu que pour un jour.";

export type PeriodOffer =
  | { kind: "price"; amount: number }
  | { kind: "unconfirmed" }
  | { kind: "unavailable" };

/**
 * What a buyer can do for one period of one product. Never multiplies: a week or a month is its own stored price.
 *  - price: sold at `amount`
 *  - unconfirmed: an official period tariff whose price is not confirmed yet (not payable)
 *  - unavailable: the product is not sold for that period (no weekly or monthly price stored)
 * For "bands" products (parking, bus) the daily answer depends on the band, so "day" returns the 0-12 h price only as a display hint.
 */
export function periodOffer(item: TariffItem, term: AccessTerm): PeriodOffer {
  const stored = term === "week" ? item.price_week : term === "month" ? item.price_month : item.pricing === "periods" ? item.price_day : item.pricing === "flat" ? item.amount_flat : item.band_0_12;
  if (stored != null) return { kind: "price", amount: stored };
  if (item.pricing === "periods") return { kind: "unconfirmed" };
  return { kind: "unavailable" };
}

/**
 * Authoritative price. Daily, weekly and monthly are separate stored prices.
 * Hour bands (parking, bus) are independent selections, not cumulative.
 * Tax is 0 until an approved tax rule exists. Stevedoring "HT" is preserved as a label, not invented VAT.
 */
export function quotePrice(
  item: TariffItem,
  band?: PurchaseInput["band"],
  extraPeriods = 0,
  term: AccessTerm = "day",
): PriceQuote {
  const taxBps = item.tax_bps ?? 0;
  const done = (base: number, extra: number, assumption: string): PriceQuote => {
    const tax = Math.round(((base + extra) * taxBps) / 10_000);
    return { base, extra, tax, total: base + extra + tax, currency: "XAF", assumption };
  };
  if (term !== "day" || item.pricing === "periods") {
    const offer = periodOffer(item, term);
    if (offer.kind === "unconfirmed") throw new Error(PRICE_NOT_CONFIRMED_EN);
    if (offer.kind === "unavailable") throw new Error(DAY_ONLY_EN);
    if (extraPeriods > 0) throw new Error("Additional time is not priced for this tariff.");
    const days = accessSpan(term);
    return done(
      offer.amount,
      0,
      days === 1
        ? "Valid for the selected calendar day (Africa/Douala), until midnight. No tax is added."
        : `Official ${days === 7 ? "weekly" : "monthly"} price (${days} days), not a multiple of the daily price. Valid from the start of the access date until midnight at the end of day ${days} (Africa/Douala). No tax is added.`,
    );
  }
  if (item.pricing === "flat") {
    return done(item.amount_flat ?? 0, 0, "Personal and company passes are valid for the selected calendar day (Africa/Douala). No tax is added.");
  }
  if (!band) throw new Error("A duration band is required for this tariff.");
  const map = { "0_12": item.band_0_12, "12_24": item.band_12_24, "24_48": item.band_24_48 } as const;
  const value = map[band];
  if (value == null) throw new Error("This duration is not priced.");
  const unit = item.extra_per_12h ?? 0;
  if (extraPeriods > 0 && unit <= 0) throw new Error("Additional time is not priced for this tariff.");
  return done(value, unit * extraPeriods, "The selected duration is a separate tariff, not a cumulative sum. No tax is added.");
}

export function bandHours(band: PurchaseInput["band"]): number {
  if (band === "0_12") return 12;
  if (band === "12_24") return 24;
  if (band === "24_48") return 48;
  return 24;
}

/** Start/end in UTC ISO, interpreted from Africa/Douala civil dates. */
export function validityWindow(input: {
  pricing: "flat" | "bands" | "periods";
  accessDate: string;
  band?: PurchaseInput["band"];
  extraPeriods?: number;
  issuedAt: Date;
  days?: number;
}): { startsAt: Date; expiresAt: Date } {
  const [y, m, d] = input.accessDate.split("-").map(Number);
  const dayStartUtc = Date.UTC(y, m - 1, d, 0, 0, 0) - DOUALA_OFFSET_MS;
  const days = Math.min(90, Math.max(1, input.days ?? 1));
  if (input.pricing !== "bands" || days > 1) {
    return { startsAt: new Date(dayStartUtc), expiresAt: new Date(dayStartUtc + days * 24 * 60 * 60 * 1000 - 1000) };
  }
  const hours = bandHours(input.band) + (input.extraPeriods ?? 0) * 12;
  const start = Math.max(input.issuedAt.getTime(), dayStartUtc);
  return { startsAt: new Date(start), expiresAt: new Date(start + hours * 60 * 60 * 1000) };
}

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function ticketReference(year: number, random: () => number): string {
  const chunk = (n: number) =>
    Array.from({ length: n }, () => REF_ALPHABET[Math.floor(random() * REF_ALPHABET.length)]).join(
      "",
    );
  return `PAD-${year}-${chunk(4)}-${chunk(4)}`;
}

/** The reference alone. A short code scans faster and stays readable in sunlight. */
export function credentialPayload(reference: string): string {
  return reference;
}

export function referenceFromScan(raw: string): string {
  const match = raw.toUpperCase().match(/PAD-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/);
  return match?.[0] ?? raw.trim().toUpperCase();
}

export function supportReference(random: () => number): string {
  const n = Math.floor(random() * 900000 + 100000);
  return `SUP-${n}`;
}

export function normalizeId(value: string): string {
  return value.replace(/[\s-]/g, "").toUpperCase();
}

export function maskId(last4: string): string {
  return `······${last4}`;
}

export function last4Of(value: string): string {
  const n = normalizeId(value);
  return n.slice(-4);
}

export function normalizePlate(value: string): string {
  return value.replace(/[\s-]/g, "").toUpperCase();
}

export type TicketSnap = {
  environment: "operational" | "simulation" | "api_test" | "live";
  status: string;
  expiresAt: string;
  usesRemaining: number;
  entryMode: string;
  paymentStatus: string;
  openEntry: boolean;
};

export type ScanContext = {
  now: string;
  checkpointMode: "demonstration" | "production";
  checkpointKnown: boolean;
  checkpointAllows: boolean;
  networkOk: boolean;
  /** Active payment mode. In live mode only tickets paid through live Smobilpay open the gate. */
  paymentMode?: "simulation" | "api_test" | "live";
};

export type Screen = "green" | "red" | "amber";

export function evaluateScan(
  ticket: TicketSnap | null,
  ctx: ScanContext,
): { screen: Screen; code: string } {
  if (!ctx.networkOk) return { screen: "amber", code: "network_unavailable" };
  if (!ticket) return { screen: "red", code: "not_found" };
  if (!ctx.checkpointKnown) return { screen: "amber", code: "checkpoint_unassigned" };
  if (ctx.paymentMode === "live" && ticket.environment !== "live") {
    return { screen: "red", code: "not_live_ticket" };
  }
  if (ctx.checkpointMode === "production" && ticket.environment === "api_test" && ctx.paymentMode !== "api_test") {
    return { screen: "red", code: "test_ticket_in_production" };
  }
  if (ticket.paymentStatus === "reversed" || ticket.status === "reversed") {
    return { screen: "red", code: "payment_reversed" };
  }
  if (ticket.status === "revoked") return { screen: "red", code: "revoked" };
  if (ticket.paymentStatus !== "succeeded") return { screen: "amber", code: "payment_unverified" };
  if (new Date(ticket.expiresAt).getTime() <= new Date(ctx.now).getTime()) {
    return { screen: "red", code: "expired" };
  }
  if (!ctx.checkpointAllows) return { screen: "red", code: "unauthorized_checkpoint" };
  if (ticket.entryMode === "parking") {
    return { screen: "green", code: ticket.openEntry ? "eligible_exit" : "eligible_entry" };
  }
  if (ticket.entryMode === "entry_exit") {
    if (ticket.openEntry) return { screen: "green", code: "eligible_exit" };
    if (ticket.usesRemaining <= 0) return { screen: "red", code: "already_consumed" };
    return { screen: "green", code: "eligible_entry" };
  }
  // Period passes (daily, weekly, monthly vehicle access) are never used up: entries and exits repeat until the period ends.
  if (ticket.entryMode === "period") {
    return { screen: "green", code: ticket.openEntry ? "eligible_exit" : "eligible_entry" };
  }
  // Calendar-day passes (person, company, motorcycle) stay valid until midnight, including after a first entry.
  if (ticket.entryMode === "single") {
    return { screen: "green", code: "eligible_entry" };
  }
  if (ticket.usesRemaining <= 0 || ticket.status === "consumed") {
    return { screen: "red", code: "already_consumed" };
  }
  return { screen: "green", code: "eligible_entry" };
}

export function evaluateIdentity(input: {
  hasIdentity: boolean;
  idProvided: boolean;
  matches: boolean;
  inspected: boolean;
}): { ok: boolean; screen: Screen; code: string } {
  if (input.hasIdentity) {
    if (!input.idProvided) return { ok: false, screen: "amber", code: "identity_outstanding" };
    if (!input.matches) return { ok: false, screen: "red", code: "identity_mismatch" };
    return { ok: true, screen: "green", code: "identity_match" };
  }
  if (!input.inspected) return { ok: false, screen: "amber", code: "inspection_outstanding" };
  return { ok: true, screen: "green", code: "physical_inspection_recorded" };
}

export function evaluatePlate(input: {
  expected: string | null;
  observed: string | null;
}): { ok: boolean; screen: Screen; code: string } {
  if (!input.expected) return { ok: true, screen: "green", code: "no_vehicle" };
  if (!input.observed) return { ok: false, screen: "amber", code: "vehicle_outstanding" };
  if (normalizePlate(input.expected) !== normalizePlate(input.observed)) {
    return { ok: false, screen: "red", code: "vehicle_mismatch" };
  }
  return { ok: true, screen: "green", code: "vehicle_match" };
}

export function fcfa(amount: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(amount)} FCFA`;
}

export function doualaLabel(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Africa/Douala",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

/** Best-effort JPEG APP1 (EXIF) removal. PNG/WebP are stored as uploaded after magic-byte checks. */
export function stripJpegExif(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const parts: Uint8Array[] = [bytes.slice(0, 2)];
  let i = 2;
  while (i + 4 < bytes.length) {
    if (bytes[i] !== 0xff) break;
    const marker = bytes[i + 1];
    if (marker === 0xda) {
      parts.push(bytes.slice(i));
      return concat(parts);
    }
    const size = (bytes[i + 2] << 8) | bytes[i + 3];
    if (size < 2 || i + 2 + size > bytes.length) break;
    const isApp1 = marker === 0xe1;
    if (!isApp1) parts.push(bytes.slice(i, i + 2 + size));
    i += 2 + size;
  }
  return bytes;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function imageMagic(bytes: Uint8Array, mime: string): boolean {
  if (mime === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8;
  if (mime === "image/png")
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (mime === "image/webp")
    return (
      bytes.length > 12 &&
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
    );
  return false;
}

// ── Vehicles (metric units: kg, t, m) ─────────────────────────────────────
export const VEHICLE_TYPES = ["motorcycle", "car", "van", "pickup", "bus", "truck", "tractor_trailer", "tanker"] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];
export const VEHICLE_TYPE_LABELS: Record<VehicleType, [string, string]> = {
  motorcycle: ["Motorcycle", "Moto"],
  car: ["Car", "Voiture"],
  van: ["Van", "Fourgonnette"],
  pickup: ["Pick-up", "Pick-up"],
  bus: ["Bus", "Autobus"],
  truck: ["Truck", "Camion"],
  tractor_trailer: ["Tractor-trailer", "Semi-remorque"],
  tanker: ["Tanker truck", "Camion-citerne"],
};
const HEAVY: VehicleType[] = ["truck", "tractor_trailer", "tanker"];

/** Common body colours. Values are stored in English; labels are bilingual. */
export const VEHICLE_COLOURS: { id: string; en: string; fr: string }[] = [
  { id: "White", en: "White", fr: "Blanc" },
  { id: "Black", en: "Black", fr: "Noir" },
  { id: "Silver", en: "Silver", fr: "Gris argent" },
  { id: "Grey", en: "Grey", fr: "Gris" },
  { id: "Blue", en: "Blue", fr: "Bleu" },
  { id: "Red", en: "Red", fr: "Rouge" },
  { id: "Green", en: "Green", fr: "Vert" },
  { id: "Yellow", en: "Yellow", fr: "Jaune" },
  { id: "Brown", en: "Brown", fr: "Marron" },
  { id: "Orange", en: "Orange", fr: "Orange" },
  { id: "Beige", en: "Beige", fr: "Beige" },
  { id: "Gold", en: "Gold", fr: "Doré" },
];

/** Makes commonly seen at the port, plus Other in the form. */
export const VEHICLE_MAKES = [
  "Toyota", "Hyundai", "Mercedes-Benz", "Peugeot", "Renault", "Nissan", "Mitsubishi",
  "Isuzu", "Ford", "Volkswagen", "Kia", "Suzuki", "Honda", "Mazda", "Iveco", "MAN",
  "Scania", "Volvo", "DAF",
] as const;

export const VISIT_PURPOSES: { id: string; en: string; fr: string }[] = [
  { id: "Delivery", en: "Delivery", fr: "Livraison" },
  { id: "Collection", en: "Collection / pickup", fr: "Enlèvement" },
  { id: "Official visit", en: "Official visit", fr: "Visite officielle" },
  { id: "Works", en: "Works / maintenance", fr: "Travaux / entretien" },
  { id: "Passenger", en: "Passenger", fr: "Transport de personnes" },
];

export const CARGO_KINDS: { id: string; en: string; fr: string }[] = [
  { id: "Empty", en: "Empty", fr: "Vide" },
  { id: "Container", en: "Container", fr: "Conteneur" },
  { id: "Cocoa", en: "Cocoa", fr: "Cacao" },
  { id: "Timber", en: "Timber", fr: "Bois" },
  { id: "Fuel", en: "Fuel", fr: "Carburant" },
  { id: "Bulk", en: "Bulk", fr: "Vrac" },
  { id: "General cargo", en: "General cargo", fr: "Marchandise générale" },
];

export function listedOrOther(value: string, ids: readonly string[]): { choice: string; other: string } {
  const v = value.trim();
  if (!v) return { choice: "", other: "" };
  const hit = ids.find((id) => id.toLowerCase() === v.toLowerCase());
  return hit ? { choice: hit, other: "" } : { choice: "other", other: v };
}

export const vehicleDetailsSchema = z.object({
  vehicleType: z.string().trim().max(40).optional(),
  vehicleMake: z.string().trim().max(40).optional(),
  vehicleModel: z.string().trim().max(40).optional(),
  vehicleColour: z.string().trim().max(30).optional(),
  vehicleAxles: z.number().int().min(1).max(24).optional(),
  /** Gross vehicle weight in kilograms. */
  vehicleGrossKg: z.number().int().min(50).max(120000).optional(),
  /** Overall length in metres. */
  vehicleLengthM: z.number().min(1).max(30).optional(),
  cargo: z.string().trim().max(120).optional(),
});
export type VehicleDetails = z.infer<typeof vehicleDetailsSchema>;

/** Which card design a ticket gets. */
export function cardKind(t: { categorySlug?: string | null; vehicleType?: string | null; itemEn?: string; vehiclePlate?: string | null; vehicleGrossKg?: number | null }): "person" | "vehicle" | "truck" {
  const type = (t.vehicleType ?? "") as VehicleType;
  if (HEAVY.includes(type)) return "truck";
  if (t.categorySlug === "parking") return "truck";
  if (t.vehicleGrossKg != null && t.vehicleGrossKg > 3500 && type !== "bus") return "truck";
  const item = (t.itemEn ?? "").toLowerCase();
  if (t.categorySlug === "vehicle") return /over 3\.5|above 3\.5/.test(item) && type !== "bus" ? "truck" : "vehicle";
  if (type) return "vehicle";
  if (/motorcycle|moto/.test(item)) return "vehicle";
  return "person";
}

/** 12 500 → "12.5 t"; 1 450 → "1 450 kg". French uses a decimal comma. */
export function formatMass(kg: number | null | undefined, lang: "en" | "fr" = "en"): string {
  if (kg == null || !Number.isFinite(kg)) return "";
  const loc = lang === "fr" ? "fr-FR" : "en-GB";
  if (kg >= 3500) return `${new Intl.NumberFormat(loc, { maximumFractionDigits: 1 }).format(kg / 1000)} t`;
  // SI style: a (narrow) space groups thousands in both languages: "3 050 kg".
  return `${new Intl.NumberFormat(loc).format(Math.round(kg)).replace(/[,\u00a0]/g, "\u202f")} kg`;
}
export function formatLength(m: number | null | undefined, lang: "en" | "fr" = "en"): string {
  if (m == null || !Number.isFinite(m)) return "";
  return `${new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 1 }).format(m)} m`;
}
export function vehicleTypeLabel(type: string | null | undefined, lang: "en" | "fr" = "en"): string {
  if (!type) return "";
  const l = VEHICLE_TYPE_LABELS[type as VehicleType];
  return l ? (lang === "fr" ? l[1] : l[0]) : type;
}
