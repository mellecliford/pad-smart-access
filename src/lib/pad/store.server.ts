// Recovered server module.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { ownerSetupIsOpen } from "@/lib/pad/staff-enrolment";
import { getSql } from "@/lib/db";
import { getRequest } from "@tanstack/react-start/server";
import {
  can,
  ROLES,
  doualaLabel,
  evaluateIdentity,
  evaluatePlate,
  evaluateScan,
  fcfa,
  imageMagic,
  last4Of,
  normalizeId,
  normalizePlate,
  accessSpan,
  quotePrice,
  referenceFromScan,
  stripJpegExif,
  supportReference,
  ticketReference,
  validityWindow,
  type Screen,
} from "@/lib/pad/domain";
import { verifyKit } from "@/lib/pad/marks";
import { sanitizeSignatureImage, SIGNATURE_MIMES } from "@/lib/pad/signature-image";
import { categorySlugs, isGateLive, listGates, saveGate, setGateStatus, zonesFromRows } from "@/lib/pad/gates";
import { isAccessDateOnOrAfterToday, PAST_ACCESS_DATE_EN } from "@/lib/pad/access-date";
import {
  authenticitySeal,
  keyedCode,
  parseTicketQr,
  plateCheck,
  signedPayload as signPad3,
  verifyTicketQr,
  type TicketWindow,
} from "@/lib/pad/ticket-crypto";
import { SmobilpayClient, SmobilpayError, cmPhone, describeErrorCode } from "@/lib/pad/smobilpay.server";
import dpsShieldInline from "../../../public/brand/dps-shield.png?inline";
import padLogoInline from "../../../public/brand/pad-logo.png?inline";
import gantryPhotoInline from "../../../public/brand/gantry.jpg?inline";

function iso(v: any) {
	if (v instanceof Date) return v.toISOString();
	if (v == null) return "";
	return String(v);
}
function num(v: any) {
	return typeof v === "number" ? v : Number(v ?? 0);
}
function obj(v: any) {
	if (v && typeof v === "object") return v;
	if (typeof v === "string") return JSON.parse(v);
	return {};
}
async function setting(sql: any, key: any) {
	return obj((await sql`select value from app_settings where key = ${key}`)[0]?.value);
}
async function audit(sql: any, actor: any, action: any, recordRef: any, outcome: any, detail: any = {}) {
	await sql`insert into audit_logs (actor, action, record_ref, outcome, detail) values (
    ${actor}, ${action}, ${recordRef}, ${outcome}, ${JSON.stringify(detail)}::jsonb
  )`;
}
var hits = globalThis;
function limited(key: any, max: any, windowMs: any) {
	const map = (hits as any).__padHits ??= new Map();
	const now = Date.now();
	const cur = map.get(key);
	if (!cur || now - cur.t > windowMs) {
		map.set(key, {
			n: 1,
			t: now
		});
		return false;
	}
	cur.n += 1;
	return cur.n > max;
}
/** Best-effort client address for throttling (first hop of x-forwarded-for, else socket). */
function clientIp(): string {
	try {
		const req = getRequest();
		const h = req?.headers;
		const fwd = h?.get("x-forwarded-for")?.split(",")[0]?.trim();
		return fwd || h?.get("x-real-ip") || h?.get("cf-connecting-ip") || "local";
	} catch {
		return "local";
	}
}
/** Same number in any format (+237, spaces, dashes) maps to one throttle bucket. */
function phoneKey(phone: any): string {
	const digits = String(phone ?? "").replace(/\D/g, "");
	return digits.slice(-9) || "none";
}
/** Throttle a public lookup per phone AND per client address. */
function lookupLimited(kind: string, phone: any, perPhone = 12, perIp = 120): boolean {
	const a = limited(`${kind}:${phoneKey(phone)}`, perPhone, 6e5);
	const b = limited(`${kind}-ip:${clientIp()}`, perIp, 6e5);
	return a || b;
}
var signingCache = globalThis as any;
/** Server-only key for QR signatures and card control codes. Env wins; else a random key kept in app_settings. */
async function signingKey(sql: any): Promise<string> {
	const env = process.env.PAD_SIGNING_KEY;
	if (env && env.length >= 16) return (signingCache.__padSignKey = env);
	if (signingCache.__padSignKey) return signingCache.__padSignKey;
	const current = await setting(sql, "security.signing_key");
	if (typeof current.v === "string" && current.v.length > 16) return (signingCache.__padSignKey = current.v);
	const v = randomBytes(32).toString("hex");
	await sql`insert into app_settings (key, value) values ('security.signing_key', ${JSON.stringify({ v })}::jsonb)
    on conflict (key) do update set value = excluded.value, updated_at = now()
    where coalesce(app_settings.value->>'v','') = ''`;
	const again = await setting(sql, "security.signing_key");
	return (signingCache.__padSignKey = typeof again.v === "string" && again.v ? again.v : v);
}
/** Card control code (printed on the card): keyed, so it cannot be computed by a forger. */
function controlFor(reference: string): string | null {
	const key = signingCache.__padSignKey;
	return key ? keyedCode(key, "ctrl", reference, 6) : null;
}
function ticketWindowOf(row: any): TicketWindow {
	return { startsAt: iso(row.starts_at), expiresAt: iso(row.expires_at), plate: row.vehicle_plate == null ? null : String(row.vehicle_plate) };
}
/** Signed QR payload: PAD3 binds the reference to the validity window. PAD2 cards still scan. */
function signedPayload(row: any): string {
	const key = signingCache.__padSignKey;
	const reference = String(row.reference);
	return key ? signPad3(key, reference, ticketWindowOf(row)) : reference;
}
function sealFor(row: any): string | null {
	const key = signingCache.__padSignKey;
	return key ? authenticitySeal(key, String(row.reference), ticketWindowOf(row)) : null;
}
function checkSignature(raw: string, window?: TicketWindow): { reference: string | null; signature: "valid" | "invalid" | "absent" } {
	const key = signingCache.__padSignKey;
	return verifyTicketQr(raw, typeof key === "string" ? key : "", window);
}
/** Gates that accept each ticket category (shown on the back of the card). Cached for a minute. */
async function loadZones(sql: any) {
	const c = signingCache.__padZones;
	if (c && Date.now() - c.t < 6e4) return c.map;
	let map: Record<string, string[]> = {};
	let mapFr: Record<string, string[]> = {};
	try {
		const z = zonesFromRows(await listGates(sql));
		map = z.en;
		mapFr = z.fr;
	} catch {
		/* zones are informative only */
	}
	signingCache.__padZones = { t: Date.now(), map, mapFr };
	return map;
}
function zonesFor(slug: string): string[] {
	return signingCache.__padZones?.map?.[slug] ?? [];
}
function zonesFrFor(slug: string): string[] {
	return signingCache.__padZones?.mapFr?.[slug] ?? [];
}
async function ensureCardKit(sql: any) {
	await signingKey(sql);
	await loadZones(sql);
}
/** Public authenticity check for a scanned card: needs the signed QR, reveals almost nothing. */
async function verifyPublic(payload: any) {
	if (limited(`verify-ip:${clientIp()}`, 30, 6e5)) return { ok: false as const, error: "Too many checks. Try again shortly." };
	const sql = await getSql();
	await ensureCardKit(sql);
	const raw = String(payload ?? "");
	const parsed = parseTicketQr(raw);
	if (parsed.format === "absent") return { ok: true as const, authentic: false, reason: "not_a_pad_code" };
	const row = (await sql`select reference, holder_name, category_name_en, category_name_fr, item_name_en, item_name_fr, status, starts_at, expires_at, environment, entry_mode from tickets where reference = ${parsed.reference}`)[0];
	if (parsed.format === "pad3" && !row) return { ok: true as const, authentic: false, reason: "unknown" };
	const signed = checkSignature(raw, row ? ticketWindowOf(row) : undefined);
	if (signed.signature === "invalid") {
		await audit(sql, null, "verify.public_forged", String(signed.reference), "rejected", {});
		return { ok: true as const, authentic: false, reason: "forged" };
	}
	if (!row) return { ok: true as const, authentic: false, reason: "unknown" };
	const now = Date.now();
	const exp = new Date(iso(row.expires_at)).getTime();
	const start = new Date(iso(row.starts_at)).getTime();
	const st = String(row.status);
	const state = st === "revoked" || st === "reversed" ? "cancelled" : exp <= now ? "expired" : st === "consumed" && String(row.entry_mode) !== "single" ? "used" : start > now ? "not_yet" : "valid";
	const parts = String(row.holder_name).trim().split(/\s+/);
	const holder = parts.map((w: string, i: number) => (i === 0 ? w : `${w[0] ?? ""}.`)).join(" ");
	return {
		ok: true as const,
		authentic: true,
		reference: String(row.reference),
		state,
		holder,
		categoryEn: String(row.category_name_en),
		categoryFr: String(row.category_name_fr),
		itemEn: String(row.item_name_en),
		itemFr: String(row.item_name_fr),
		startsAt: iso(row.starts_at),
		expiresAt: iso(row.expires_at),
		environment: String(row.environment)
	};
}
async function pepper(sql: any) {
	const current = await setting(sql, "security.id_pepper");
	if (typeof current.v === "string" && current.v.length > 16) return current.v;
	const v = randomBytes(32).toString("hex");
	await sql`update app_settings set value = ${JSON.stringify({ v })}::jsonb, updated_at = now()
    where key = 'security.id_pepper' and coalesce(value->>'v','') = ''`;
	const again = await setting(sql, "security.id_pepper");
	return typeof again.v === "string" && again.v ? again.v : v;
}
function idHmac(pepperValue: any, idNumber: any) {
	return createHmac("sha256", pepperValue).update(normalizeId(idNumber)).digest("hex");
}
/** Legacy key kept ONLY to decrypt values sealed before the hardening release. */
function legacyKey() {
	return scryptSync("pad-demo-not-a-production-kms", "pad-smart-access", 32);
}
/** Encryption key comes from the PAD_DATA_KEY environment secret; falls back to the legacy key so nothing breaks. */
function dataKey() {
	const env = process.env.PAD_DATA_KEY;
	if (env && env.length >= 16) return scryptSync(env, "pad-smart-access-v2", 32);
	return legacyKey();
}
function sealSecret(plain: any) {
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", dataKey(), iv);
	const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
	const tag = cipher.getAuthTag();
	return `${iv.toString("hex")}.${tag.toString("hex")}.${enc.toString("hex")}`;
}
function openSecret(payload: any) {
	const [iv, tag, enc] = payload.split(".");
	for (const key of [dataKey(), legacyKey()]) {
		try {
			const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "hex"));
			decipher.setAuthTag(Buffer.from(tag, "hex"));
			return Buffer.concat([decipher.update(Buffer.from(enc, "hex")), decipher.final()]).toString("utf8");
		} catch {
			/* try the legacy key next */
		}
	}
	throw new Error("Stored secret could not be decrypted.");
}
function mask(value: any) {
	if (value.length <= 4) return "••••";
	return `${"•".repeat(8)}${value.slice(-4)}`;
}
async function loadItem(sql: any, id: any) {
	return (await sql`
    select i.*, c.slug as category_slug, c.name_en as category_name_en, c.name_fr as category_name_fr, c.status as category_status
    from tariff_items i join tariff_categories c on c.id = i.category_id
    where i.id = ${id}`)[0] ?? null;
}
function asItem(row: any) {
	return {
		id: String(row.id),
		pricing: (row.pricing === "bands" ? "bands" : row.pricing === "periods" ? "periods" : "flat") as "flat" | "bands" | "periods",
		amount_flat: row.amount_flat == null ? null : num(row.amount_flat),
		price_day: row.price_day == null ? null : num(row.price_day),
		price_week: row.price_week == null ? null : num(row.price_week),
		price_month: row.price_month == null ? null : num(row.price_month),
		band_0_12: row.band_0_12 == null ? null : num(row.band_0_12),
		band_12_24: row.band_12_24 == null ? null : num(row.band_12_24),
		band_24_48: row.band_24_48 == null ? null : num(row.band_24_48),
		extra_per_12h: row.extra_per_12h == null ? null : num(row.extra_per_12h),
		tax_bps: num(row.tax_bps),
		entry_mode: String(row.entry_mode),
		validity_hours: row.validity_hours == null ? null : num(row.validity_hours)
	};
}
async function getCatalog() {
	const sql = await getSql();
	const categories = await sql`select * from tariff_categories order by sort`;
	const items = await sql`select * from tariff_items order by name_en`;
	return {
		categories: categories.map(publicCategory),
		items: items.map(publicItem),
		assumptions: [
			"Tariffs are provisional transcriptions of the photographed Douala-Bonabéri board.",
			"Access prices are official daily, weekly and monthly amounts. A week is 7 days and a month is 30 days. Each is its own price, never the daily price multiplied.",
			"Vehicles of 3.5 t and over, tariff 1: daily 5,963 FCFA, weekly 18,000 FCFA, monthly 38,000 FCFA.",
			"Duration bands (parking, bus) are priced independently, not cumulatively, until the port confirms the rule.",
			"No tax is added. Stevedoring prices marked HT stay exclusive of unconfirmed tax.",
			"Rate 2 is stored and is not charged.",
			"Simulation collects no real money."
		]
	};
}
function publicCategory(row: any) {
	return {
		id: String(row.id),
		slug: String(row.slug),
		nameEn: String(row.name_en),
		nameFr: String(row.name_fr),
		descriptionEn: String(row.description_en),
		descriptionFr: String(row.description_fr),
		status: String(row.status)
	};
}
function publicItem(row: any) {
	return {
		id: String(row.id),
		categoryId: String(row.category_id),
		nameEn: String(row.name_en),
		nameFr: String(row.name_fr),
		pricing: String(row.pricing),
		amountFlat: row.amount_flat == null ? null : num(row.amount_flat),
		priceDay: row.price_day == null ? null : num(row.price_day),
		priceWeek: row.price_week == null ? null : num(row.price_week),
		priceMonth: row.price_month == null ? null : num(row.price_month),
		band012: row.band_0_12 == null ? null : num(row.band_0_12),
		band1224: row.band_12_24 == null ? null : num(row.band_12_24),
		band2448: row.band_24_48 == null ? null : num(row.band_24_48),
		extraPer12h: row.extra_per_12h == null ? null : num(row.extra_per_12h),
		rate2: row.rate_2 == null ? null : num(row.rate_2),
		taxLabel: row.tax_label == null ? null : String(row.tax_label),
		entryMode: String(row.entry_mode),
		status: String(row.status),
		assumptionEn: String(row.assumption_en),
		assumptionFr: String(row.assumption_fr),
		version: num(row.version)
	};
}
async function getPublicConfig() {
	const sql = await getSql();
	const mode = await activeMode(sql);
	return {
		environment: mode,
		paymentMode: mode,
		purchasesOpen: Boolean((await setting(sql, "maintenance.purchases_open")).open ?? true),
		checkpointMode: String((await setting(sql, "operations.checkpoint_mode")).mode ?? "production"),
		realMoney: mode === "live",
		paymentSimulated: mode === "simulation",
		bootstrapCodeRequired: Boolean(process.env.PAD_BOOTSTRAP_CODE) || process.env.NODE_ENV === "production"
	};
}
async function previewQuote(input: any) {
	const row = await loadItem(await getSql(), input.tariffItemId);
	if (!row || row.status !== "active" || row.category_status !== "active") return {
		ok: false as const,
		error: "This tariff is not available."
	};
	try {
		return {
			ok: true as const,
			quote: quotePrice(asItem(row), input.band, input.extraPeriods ?? 0, input.term ?? "day"),
			item: publicItem(row),
			categorySlug: String(row.category_slug)
		};
	} catch (err) {
		return {
			ok: false as const,
			error: err instanceof Error ? err.message : "Unable to price this ticket."
		};
	}
}
async function savePhoto(sql: any, input: any) {
	if (!input.photoBase64 || !input.photoMime) return null;
	const raw = Buffer.from(input.photoBase64, "base64");
	if (raw.length < 32 || raw.length > 15e5) throw new Error("Photograph must be under 1.5 MB after compression.");
	const bytes = new Uint8Array(raw);
	if (!imageMagic(bytes, input.photoMime)) throw new Error("Photograph content does not match its type.");
	const cleaned = input.photoMime === "image/jpeg" ? stripJpegExif(bytes) : bytes;
	const id = `ph_${randomBytes(9).toString("hex")}`;
	await sql`insert into photos (id, mime, data_base64) values (
    ${id}, ${input.photoMime}, ${Buffer.from(cleaned).toString("base64")}
  )`;
	return id;
}
const VEHICLE_COLS = ["vehicle_type", "vehicle_make", "vehicle_model", "vehicle_colour", "vehicle_axles", "vehicle_gross_kg", "vehicle_length_m", "cargo"] as const;
function vehicleValues(input: any) {
	const t = (v: any) => (typeof v === "string" && v.trim() ? v.trim() : null);
	const n = (v: any) => (typeof v === "number" && Number.isFinite(v) ? v : null);
	return {
		vehicle_type: t(input.vehicleType),
		vehicle_make: t(input.vehicleMake),
		vehicle_model: t(input.vehicleModel),
		vehicle_colour: t(input.vehicleColour),
		vehicle_axles: n(input.vehicleAxles),
		vehicle_gross_kg: n(input.vehicleGrossKg),
		vehicle_length_m: n(input.vehicleLengthM),
		cargo: t(input.cargo)
	};
}
async function saveVehicleDetails(sql: any, orderId: string, input: any) {
	const v = vehicleValues(input);
	if (Object.values(v).every((x) => x == null)) return;
	await sql`update orders set vehicle_type = ${v.vehicle_type}, vehicle_make = ${v.vehicle_make}, vehicle_model = ${v.vehicle_model},
    vehicle_colour = ${v.vehicle_colour}, vehicle_axles = ${v.vehicle_axles}, vehicle_gross_kg = ${v.vehicle_gross_kg},
    vehicle_length_m = ${v.vehicle_length_m}, cargo = ${v.cargo} where id = ${orderId}`;
}
function vehicleDto(row: any) {
	const s = (v: any) => (v == null ? null : String(v));
	const n = (v: any) => (v == null ? null : Number(v));
	return {
		vehicleType: s(row.vehicle_type),
		vehicleMake: s(row.vehicle_make),
		vehicleModel: s(row.vehicle_model),
		vehicleColour: s(row.vehicle_colour),
		vehicleAxles: n(row.vehicle_axles),
		vehicleGrossKg: n(row.vehicle_gross_kg),
		vehicleLengthM: n(row.vehicle_length_m),
		cargo: s(row.cargo)
	};
}
async function runPurchase(input: any, actor: any) {
	const sql = await getSql();
	if (limited(`buy:${phoneKey(input.phone)}`, 8, 6e5) || limited(`buy-ip:${clientIp()}`, 30, 6e5)) return {
		ok: false as const,
		error: "Too many attempts. Wait a few minutes and try again."
	};
	const existing = await sql`select id from orders where idempotency_key = ${input.idempotencyKey}`;
	if (existing[0]) return loadOrderResult(sql, String(existing[0].id));
	if (!Boolean((await setting(sql, "maintenance.purchases_open")).open ?? true)) return {
		ok: false as const,
		error: "New purchases are suspended."
	};
	if (!isAccessDateOnOrAfterToday(String(input.accessDate ?? ""))) return {
		ok: false as const,
		error: PAST_ACCESS_DATE_EN
	};
	const paymentEnv = await activeMode(sql);
	if (input.channel === "counter" && !actor) return {
		ok: false as const,
		error: "Counter sales require a signed-in counter agent."
	};
	const row = await loadItem(sql, input.tariffItemId);
	if (!row || row.status !== "active" || row.category_status !== "active") return {
		ok: false as const,
		error: "This tariff is not available."
	};
	const days = accessSpan(input.term);
	let quote;
	try {
		quote = quotePrice(asItem(row), input.band, input.extraPeriods ?? 0, input.term ?? "day");
	} catch (err) {
		return {
			ok: false as const,
			error: err instanceof Error ? err.message : "Pricing failed."
		};
	}
	const idPepper = await pepper(sql);
	let idH = null;
	let idLast = null;
	let idFull = null;
	if (input.idType !== "none" && input.idNumber && input.idNumber.trim().length >= 4) {
		idH = idHmac(idPepper, input.idNumber);
		idLast = last4Of(input.idNumber);
		idFull = normalizeId(input.idNumber);
	}
	const plate = input.vehiclePlate ? normalizePlate(input.vehiclePlate) : null;
	if ((String(row.category_slug) === "vehicle" || String(row.category_slug) === "parking" || input.vehicleType) && !plate) return {
		ok: false as const,
		error: "Enter the vehicle registration (plate number)."
	};
	{
		const itemEn = String(row.name_en ?? "");
		const kg = input.vehicleGrossKg;
		if (kg != null && /up to 3\.5/i.test(itemEn) && kg > 3500) return {
			ok: false as const,
			error: "This tariff is for vehicles up to 3.5 t (3 500 kg). Choose the tariff for vehicles over 3.5 t."
		};
		if (kg != null && /over 3\.5/i.test(itemEn) && kg <= 3500) return {
			ok: false as const,
			error: "This tariff is for vehicles over 3.5 t (3 500 kg)."
		};
	}
	let photoId = null;
	try {
		photoId = await savePhoto(sql, input);
	} catch (err) {
		return {
			ok: false as const,
			error: err instanceof Error ? err.message : "Photograph rejected."
		};
	}
	const orderId = `ord_${randomBytes(8).toString("hex")}`;
	const orderRef = `ORD-${(/* @__PURE__ */ new Date()).getUTCFullYear()}-${randomInt(1e5, 999999)}`;
	const paymentId = `pay_${randomBytes(8).toString("hex")}`;
	const snapshot = publicItem(row);
	if (paymentEnv !== "simulation") return startProviderPayment(sql, {
		input, actor, row, quote, days, idH, idLast, idFull, plate, photoId, orderId, orderRef, paymentId, snapshot, env: paymentEnv
	});
	let status = "failed";
	let reason = "";
	let providerAmount = null;
	let confirmAfter = null;
	const providerAvailable = Boolean((await setting(sql, "simulation.provider_available")).available ?? true);
	const delayMs = num((await setting(sql, "simulation.delay_ms")).ms ?? 15e3);
	// Security: a public buyer must never choose the payment result. Only a signed-in
	// counter agent (or an admin-enabled training switch) may pick a simulated outcome.
	const clientOutcomeAllowed = input.channel === "counter" || Boolean((await setting(sql, "simulation.client_outcome")).allowed);
	let outcome = clientOutcomeAllowed ? input.simulationOutcome : undefined;
	if (!outcome) outcome = String((await setting(sql, "simulation.default_outcome")).outcome ?? "success");
	if (!providerAvailable || outcome === "provider_unavailable") {
		status = "failed";
		reason = "provider_unavailable";
	} else switch (outcome) {
		case "success":
		case "duplicate_notification":
		case "reversal":
			status = "succeeded";
			break;
		case "failed":
			status = "failed";
			reason = "declined";
			break;
		case "insufficient":
			status = "failed";
			reason = "insufficient_balance";
			break;
		case "cancelled":
			status = "cancelled";
			reason = "cancelled";
			break;
		case "pending":
			status = "pending";
			reason = "awaiting_customer_authorization";
			break;
		case "timeout":
			status = "timeout";
			reason = "timeout";
			break;
		case "delayed":
			status = "pending";
			reason = "delayed_confirmation";
			confirmAfter = new Date(Date.now() + delayMs).toISOString();
			break;
		case "amount_mismatch":
			status = "amount_mismatch";
			reason = "amount_mismatch";
			providerAmount = quote.total + 100;
			break;
		default:
			status = "failed";
			reason = "declined";
	}
	await sql`insert into orders (
    id, reference, idempotency_key, environment, channel, tariff_item_id, tariff_version, tariff_snapshot,
    band, extra_periods, amount, tax, total, holder_name, phone, payer_phone, id_type, id_hmac, id_last4, id_number, term_days,
    company_name, employee_ref, vehicle_plate, photo_id, access_date, user_id, counter_agent_id, status
  ) values (
    ${orderId}, ${orderRef}, ${input.idempotencyKey}, ${paymentEnv}, ${input.channel}, ${String(row.id)}, ${num(row.version)},
    ${JSON.stringify(snapshot)}::jsonb, ${input.band ?? null}, ${input.extraPeriods ?? 0}, ${quote.base + quote.extra},
    ${quote.tax}, ${quote.total}, ${input.holderName}, ${input.phone}, ${input.payerPhone || input.phone},
    ${input.idType}, ${idH}, ${idLast}, ${idFull}, ${days}, ${input.companyName || null}, ${input.employeeRef || null}, ${plate},
    ${photoId}, ${input.accessDate}, ${actor}, ${input.channel === "counter" ? actor : null},
    ${status === "succeeded" ? "paid" : status}
  )`;
	await saveVehicleDetails(sql, orderId, input);
	if (input.bulkId) await sql`update orders set bulk_id = ${String(input.bulkId)}, quantity = 1 where id = ${orderId}`;
	const providerRef = `PAY-${randomInt(1e7, 99999999)}`;
	await sql`insert into payments (
    id, order_id, environment, method, amount, status, provider_ref, provider_amount, reason, confirm_after
  ) values (
    ${paymentId}, ${orderId}, ${paymentEnv}, ${input.method}, ${quote.total}, ${status}, ${providerRef},
    ${providerAmount}, ${reason || null}, ${confirmAfter}
  )`;
	await sql`insert into payment_events (payment_id, kind, detail) values (
    ${paymentId}, 'initiated', ${JSON.stringify({
		environment: paymentEnv,
		outcome: outcome ?? null
	})}::jsonb
  )`;
	if (outcome === "duplicate_notification" && status === "succeeded") await sql`insert into payment_events (payment_id, kind, detail) values (
      ${paymentId}, 'duplicate_ignored', '{"note":"Second notification ignored"}'::jsonb
    )`;
	await audit(sql, actor, "payment.initiated", orderRef, status, {
		environment: paymentEnv,
		total: quote.total
	});
	let ticket = null;
	if (status === "succeeded") ticket = await issueTicket(sql, orderId, paymentId, outcome === "reversal");
	await sql`insert into notifications (channel, destination, template, body, status, environment) values (
    'in_app', ${input.phone}, ${status === "succeeded" ? "ticket_issued" : status},
    ${status === "succeeded" ? `Access ticket issued for order ${orderRef}. ${fcfa(quote.total)}. Present the QR at the checkpoint.` : `Payment not completed for order ${orderRef}. ${reason}. No money was taken.`},
    'recorded', ${paymentEnv}
  )`;
	return {
		ok: true as const,
		orderReference: orderRef,
		orderId,
		environment: paymentEnv,
		status,
		reason,
		total: quote.total,
		currency: "XAF",
		method: input.method,
		providerRef,
		quote,
		ticket,
		simulation: true
	};
}
async function issueTicket(sql: any, orderId: any, paymentId: any, reverseAfter: any) {
	await ensureCardKit(sql);
	const order = (await sql`select * from orders where id = ${orderId}`)[0];
	const payment = (await sql`select * from payments where id = ${paymentId}`)[0];
	if (!order || !payment) throw new Error("Order missing.");
	const existing = await sql`select id from tickets where order_id = ${orderId}`;
	if (existing[0]) return publicTicket((await sql`select * from tickets where id = ${existing[0].id}`)[0], null);
	const itemRow = await loadItem(sql, String(order.tariff_item_id));
	if (!itemRow) throw new Error("Tariff missing.");
	const item = asItem(itemRow);
	const issuedAt = /* @__PURE__ */ new Date();
	const window = validityWindow({
		pricing: item.pricing,
		accessDate: iso(order.access_date).slice(0, 10),
		band: order.band ?? void 0,
		extraPeriods: num(order.extra_periods),
		issuedAt,
		days: num(order.term_days) || 1,
	});
	const token = randomBytes(32).toString("hex");
	const tokenHash = createHash("sha256").update(token).digest("hex");
	const year = Number(new Intl.DateTimeFormat("en-GB", {
		timeZone: "Africa/Douala",
		year: "numeric"
	}).format(issuedAt));
	let reference = ticketReference(year, () => randomInt(0, 32) / 32);
	for (let i = 0; i < 4; i += 1) {
		if (!(await sql`select 1 from tickets where reference = ${reference}`).length) break;
		reference = ticketReference(year, () => randomInt(0, 32) / 32);
	}
	const env = String(order.environment);
	const watermark = env === "api_test" ? "TEST" : env === "simulation" ? "SIMULATED" : null;
	const uses = item.entry_mode === "multi" ? num(itemRow.max_uses) || 8 : item.entry_mode === "entry_exit" ? 1 : 1;
	const ticketId = `tck_${randomBytes(8).toString("hex")}`;
	await sql`insert into tickets (
    id, reference, order_id, payment_id, environment, token_hash, category_slug, category_name_en, category_name_fr,
    item_name_en, item_name_fr, holder_name, phone, id_last4, id_hmac, id_number, company_name, vehicle_plate, photo_id,
    amount, method, payment_reference, entry_mode, uses_remaining, status, starts_at, expires_at, assumption, watermark
  ) values (
    ${ticketId}, ${reference}, ${orderId}, ${paymentId}, ${env}, ${tokenHash}, ${String(itemRow.category_slug)},
    ${String(itemRow.category_name_en)}, ${String(itemRow.category_name_fr)}, ${String(itemRow.name_en)},
    ${String(itemRow.name_fr)}, ${String(order.holder_name)}, ${String(order.phone)}, ${order.id_last4 ?? null},
    ${order.id_hmac ?? null}, ${order.id_number ?? null}, ${order.company_name ?? null}, ${order.vehicle_plate ?? null}, ${order.photo_id ?? null},
    ${num(order.total)}, ${String(payment.method)}, ${String(payment.provider_ref ?? payment.id)},
    ${item.entry_mode}, ${uses}, 'issued', ${window.startsAt.toISOString()}, ${window.expiresAt.toISOString()},
    ${String(itemRow.assumption_en)}, ${watermark}
  )`;
	if (order.employee_ref) await sql`update tickets set employee_ref = ${String(order.employee_ref)} where id = ${ticketId}`;
	if (order.vehicle_type || order.vehicle_make || order.vehicle_gross_kg != null || order.cargo || order.vehicle_colour || order.vehicle_axles != null) await sql`update tickets set
    vehicle_type = ${order.vehicle_type ?? null}, vehicle_make = ${order.vehicle_make ?? null}, vehicle_model = ${order.vehicle_model ?? null},
    vehicle_colour = ${order.vehicle_colour ?? null}, vehicle_axles = ${order.vehicle_axles ?? null}, vehicle_gross_kg = ${order.vehicle_gross_kg ?? null},
    vehicle_length_m = ${order.vehicle_length_m ?? null}, cargo = ${order.cargo ?? null} where id = ${ticketId}`;
	if (item.entry_mode === "parking") {
		const active = await sql`select id from parking_sessions where plate = ${String(order.vehicle_plate ?? "")} and status = 'active'`;
		if (order.vehicle_plate && active.length) await sql`update tickets set status = 'revoked', watermark = 'REVOKED — contradictory active parking' where id = ${ticketId}`;
		else await sql`insert into parking_sessions (
        id, ticket_id, plate, category_name, expires_at, amount_paid, extra_unit, status
      ) values (
        ${`pk_${randomBytes(6).toString("hex")}`}, ${ticketId}, ${String(order.vehicle_plate ?? "UNSET")},
        ${String(itemRow.name_en)}, ${window.expiresAt.toISOString()}, ${num(order.total)},
        ${num(itemRow.extra_per_12h)}, 'scheduled'
      )`;
	}
	await sql`insert into payment_events (payment_id, kind, detail) values (
    ${paymentId}, 'token_seal', ${JSON.stringify({ seal: sealSecret(`PAD1.${token}`) })}::jsonb
  )`;
	await sql`insert into payment_events (payment_id, kind, detail) values (
    ${paymentId}, 'ticket_issued', ${JSON.stringify({ reference })}::jsonb
  )`;
	await audit(sql, null, "ticket.issued", reference, "ok", { environment: env });
	if (reverseAfter) {
		await sql`update payments set status = 'reversed', reason = 'simulated_reversal', updated_at = now() where id = ${paymentId}`;
		await sql`update orders set status = 'reversed' where id = ${orderId}`;
		await sql`update tickets set status = 'reversed', watermark = 'REVERSED' where id = ${ticketId}`;
		await sql`insert into payment_events (payment_id, kind, detail) values (${paymentId}, 'reversed', '{}'::jsonb)`;
		await audit(sql, null, "payment.reversed", reference, "reversed", {});
	}
	return publicTicket((await sql`select * from tickets where id = ${ticketId}`)[0], null);
}
function publicTicket(row: any, qr: any) {
	const env = String(row.environment);
	return {
		id: String(row.id),
		reference: String(row.reference),
		environment: env,
		watermark: row.watermark == null ? null : String(row.watermark),
		categoryEn: String(row.category_name_en),
		categoryFr: String(row.category_name_fr),
		itemEn: String(row.item_name_en),
		itemFr: String(row.item_name_fr),
		holderName: String(row.holder_name),
		idMasked: row.id_last4 ? `······${row.id_last4}` : null,
		// Privacy: the full identity number never leaves the server on public endpoints.
		idNumber: null,
		idType: row.id_type == null ? null : String(row.id_type),
		companyName: row.company_name == null ? null : String(row.company_name),
		employeeRef: row.employee_ref == null ? null : String(row.employee_ref),
		vehiclePlate: row.vehicle_plate == null ? null : String(row.vehicle_plate),
		...vehicleDto(row),
		control: controlFor(String(row.reference)),
		seal: sealFor(row),
		plateCheck: row.vehicle_plate ? (signingCache.__padSignKey ? plateCheck(signingCache.__padSignKey, String(row.reference), String(row.vehicle_plate)) : null) : null,
		qrPayload: signedPayload(row),
		categorySlug: row.category_slug == null ? null : String(row.category_slug),
		zones: zonesFor(String(row.category_slug ?? "")),
		zonesFr: zonesFrFor(String(row.category_slug ?? "")),
		amount: num(row.amount),
		method: String(row.method),
		paymentReference: String(row.payment_reference),
		status: String(row.status),
		startsAt: iso(row.starts_at),
		expiresAt: iso(row.expires_at),
		issuedAt: iso(row.created_at),
		assumption: String(row.assumption),
		entryMode: String(row.entry_mode),
		usesRemaining: num(row.uses_remaining),
		photoId: row.photo_id == null ? null : String(row.photo_id),
		qr,
		offlineNote: "Saved tickets can be shown offline. Entry still requires a live verification."
	};
}
async function qrDataUrl(payload: any) {
	const QR: any = await import("qrcode");
	const draw = QR.default?.toDataURL ?? QR.toDataURL;
	return draw(payload, {
		errorCorrectionLevel: "M",
		margin: 1,
		width: 280,
		color: {
			dark: "#0A2844",
			light: "#FFFFFF"
		}
	});
}
async function loadOrderResult(sql: any, orderId: any) {
	await ensureCardKit(sql);
	const orders = await sql`select * from orders where id = ${orderId}`;
	const payments = await sql`select * from payments where order_id = ${orderId} order by created_at desc limit 1`;
	const tickets = await sql`select * from tickets where order_id = ${orderId}`;
	const order = orders[0];
	const payment = payments[0];
	return {
		ok: true as const,
		orderReference: String(order.reference),
		orderId,
		environment: String(order.environment),
		status: String(payment?.status ?? order.status),
		reason: payment?.reason == null ? "" : String(payment.reason),
		total: num(order.total),
		currency: "XAF",
		method: String(payment?.method ?? ""),
		providerRef: payment?.provider_ref == null ? null : String(payment.provider_ref),
		quote: {
			base: num(order.amount),
			extra: 0,
			tax: num(order.tax),
			total: num(order.total),
			currency: "XAF",
			assumption: ""
		},
		ticket: tickets[0] ? publicTicket(tickets[0], null) : null,
		simulation: String(payment?.environment ?? "") === "simulation",
		provider: String(payment?.provider ?? "simulation"),
		replayed: true
	};
}
async function getTicket(reference: any, phone: any, internal = false) {
	if (!internal && lookupLimited("ticket", phone, 20)) return {
		ok: false as const,
		error: "Too many lookups. Try again shortly."
	};
	const sql = await getSql();
	await ensureCardKit(sql);
	const raw = phone.trim();
	const digits = raw.replace(/\D/g, "");
	const rows = await sql`select * from tickets
    where reference = ${reference.trim().toUpperCase()}
      and (
        phone = ${raw}
        or replace(replace(replace(phone, ' ', ''), '-', ''), '+', '') = ${digits}
        or (
          ${digits.length} >= 9
          and right(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = right(${digits}, 9)
        )
      )`;
	if (!rows[0]) return {
		ok: false as const,
		error: "No ticket matches that reference and telephone number."
	};
	return {
		ok: true as const,
		ticket: publicTicket(rows[0], null)
	};
}
async function ticketsByPhone(phone: any, secret: any = "") {
	const raw = phone.trim();
	const proof = String(secret ?? "").replace(/[\s-]/g, "").toUpperCase();
	const digits = raw.replace(/\D/g, "");
	if (digits.length < 8) return {
		ok: false as const,
		error: "Enter the telephone number used at purchase."
	};
	if (lookupLimited("phone", digits, 8, 60)) return {
		ok: false as const,
		error: "Too many lookups. Try again shortly."
	};
	if (proof.length < 4) return {
		ok: false as const,
		error: "Enter the last 4 characters of your ticket number or the last 4 digits of your ID."
	};
	const sql0 = await getSql();
	await ensureCardKit(sql0);
	const found = await sql0`select * from tickets
    where phone = ${raw}
       or replace(replace(replace(phone, ' ', ''), '-', ''), '+', '') = ${digits}
       or (
         ${digits.length} >= 9
         and right(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = right(${digits}, 9)
       )
    order by created_at desc
    limit 50`;
	// Security: the phone number alone is not proof of ownership (numbers are easy to guess).
	// The caller must also know something printed on the ticket or on their ID card.
	const tail = proof.slice(-4);
	const rows = found.filter((row: any) =>
		String(row.reference).replace(/-/g, "").endsWith(proof.replace(/-/g, "")) ||
		(row.id_last4 && String(row.id_last4) === tail)
	).slice(0, 20);
	if (!rows.length) return {
		ok: false as const,
		error: "No ticket matches that telephone number and code."
	};
	return {
		ok: true as const,
		tickets: rows.map((row) => publicTicket(row, null))
	};
}
async function recover(input: any) {
	if (lookupLimited("recover", input.phone, 8, 30)) return {
		ok: false as const,
		error: "Too many recovery attempts."
	};
	const sql = await getSql();
	await ensureCardKit(sql);
	const orders = await sql`select * from orders where reference = ${input.orderReference.trim()} and phone = ${input.phone.trim()}`;
	if (!orders[0]) return {
		ok: false as const,
		error: "No order matches that reference and telephone number."
	};
	const order = orders[0];
	const payment = (await sql`select * from payments where order_id = ${String(order.id)} order by created_at desc limit 1`)[0];
	if (!payment) return {
		ok: false as const,
		error: "Payment record missing."
	};
	if (String(payment.provider ?? "simulation") === "smobilpay") {
		const fresh = await refreshPayment(sql, payment, { minGapMs: 5000 });
		Object.assign(payment, fresh ?? {});
	}
	if (input.providerRef && payment.provider_ref && input.providerRef.trim() !== String(payment.provider_ref)) return {
		ok: false as const,
		error: "Provider reference does not match this order."
	};
	const tickets = await sql`select * from tickets where order_id = ${String(order.id)} and status not in ('reversed')`;
	if (tickets[0]) return {
		ok: true as const,
		status: "already_issued",
		ticket: publicTicket(tickets[0], null),
		supportReference: null
	};
	if (String(payment.provider ?? "simulation") === "simulation" && String(payment.status) === "pending" && payment.confirm_after && new Date(iso(payment.confirm_after)).getTime() <= Date.now()) {
		await sql`update payments set status = 'succeeded', reason = null, updated_at = now() where id = ${String(payment.id)}`;
		await sql`update orders set status = 'paid' where id = ${String(order.id)}`;
		const ticket = await issueTicket(sql, String(order.id), String(payment.id), false);
		await audit(sql, null, "payment.reconciled", String(order.reference), "ticket_issued", {});
		return {
			ok: true as const,
			status: "reconciled",
			ticket,
			supportReference: null
		};
	}
	if (String(payment.status) === "succeeded") return {
		ok: true as const,
		status: "ticket_issued",
		ticket: await issueTicket(sql, String(order.id), String(payment.id), false),
		supportReference: null
	};
	const sup = supportReference(() => randomInt(0, 1e9) / 1e9);
	await sql`insert into support_cases (id, reference, kind, phone, order_reference, summary, status) values (
    ${`sc_${randomBytes(6).toString("hex")}`}, ${sup}, 'money_deducted', ${input.phone}, ${String(order.reference)},
    ${`Unresolved ${payment.status}. No second debit was created.`}, 'open'
  )`;
	await audit(sql, null, "payment.recovery_escalated", String(order.reference), "support", { support: sup });
	return {
		ok: true as const,
		status: String(payment.status),
		ticket: null,
		supportReference: sup,
		message: "No second payment was started. The case is with customer support."
	};
}
async function photoForTicket(reference: any, phone: any) {
	if (lookupLimited("photo", phone, 20)) return null;
	const got = await getTicket(reference, phone, true);
	if (!got.ok || !got.ticket?.photoId) return null;
	const rows = await (await getSql())`select mime, data_base64 from photos where id = ${got.ticket.photoId}`;
	if (!rows[0]) return null;
	return {
		mime: String(rows[0].mime),
		dataBase64: String(rows[0].data_base64)
	};
}
async function ticketPdf(reference: any, phone: any) {
  const got = await getTicket(reference, phone);
  if (!got.ok || !got.ticket) return got;
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const QR: any = await import("qrcode");
  const draw = QR.default?.toDataURL ?? QR.toDataURL;
  const t = got.ticket;
  const kit = { ...verifyKit(t.reference) };
  if (t.control) { kit.control = t.control; kit.letters = t.control.split(""); }
  const dataUrl = await draw(t.qrPayload || t.reference, {
    errorCorrectionLevel: "H",
    margin: 1,
    width: 360,
    color: { dark: "#07131C", light: "#FFFFFF" },
  });
  const png = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  const doc = await PDFDocument.create();
  doc.setTitle(t.reference);
  doc.setAuthor("Douala Port Security");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const qr = await doc.embedPng(png);
  const decode = (value: any) => Buffer.from(value.includes(",") ? value.slice(value.indexOf(",") + 1) : value, "base64");
  const padPng = await doc.embedPng(decode(padLogoInline));
  const dpsPng = await doc.embedPng(decode(dpsShieldInline));
  const gantryJpg = await doc.embedJpg(decode(gantryPhotoInline));
  const green = rgb(0, 0.478, 0.369);
  const red = rgb(0.808, 0.067, 0.149);
  const yellow = rgb(0.988, 0.82, 0.086);
  const ink = rgb(0.04, 0.16, 0.25);
  const white = rgb(1, 1, 1);
  const safe = (value: any) => String(value ?? "").replace(/[\u202F\u00A0]/g, " ").replace(/[–—]/g, "-").replace(/[^\x20-\x7E\u00C0-\u00FF]/g, "");
  const page = doc.addPage([595.28, 841.89]);
  page.drawImage(gantryJpg, { x: 36, y: 730, width: 220, height: 36 });
  page.drawText("DPS  ~  DPS  ~  DPS  ~  DPS  ~  DPS  ~  DPS  ~  WOURI", { x: 24, y: 828, size: 8, font: bold, color: ink });
  page.drawRectangle({ x: 0, y: 561, width: 18, height: 281, color: green });
  page.drawRectangle({ x: 0, y: 280, width: 18, height: 281, color: red });
  page.drawRectangle({ x: 0, y: 0, width: 18, height: 280, color: yellow });
  page.drawRectangle({ x: 18, y: 778, width: 42, height: 42, color: white });
  page.drawImage(padPng, { x: 20, y: 780, width: 38, height: 38 });
  page.drawImage(dpsPng, { x: 68, y: 776, width: 46, height: 46 });
  page.drawText("PORT AUTONOME DE DOUALA", { x: 124, y: 806, size: 9, font: bold, color: green });
  page.drawText("Douala Port Security", { x: 124, y: 788, size: 14, font: bold, color: red });
  page.drawText("Wouri, Douala, Cameroun", { x: 124, y: 774, size: 8, font, color: ink });
  page.drawText(safe(t.reference), { x: 124, y: 758, size: 10, font: bold, color: green });
  page.drawText(safe(t.holderName).slice(0, 34), { x: 180, y: 700, size: 16, font: bold, color: ink });
  page.drawText(safe(t.categoryEn), { x: 180, y: 682, size: 10, font, color: ink });
  page.drawText(safe(t.itemEn).slice(0, 40), { x: 180, y: 668, size: 10, font: bold, color: ink });
  page.drawText(kit.control, { x: 180, y: 650, size: 12, font: bold, color: red });
  const portrait = await photoForTicket(reference, phone);
  page.drawRectangle({ x: 36, y: 560, width: 120, height: 150, color: white, borderColor: green, borderWidth: 2 });
  if (portrait && (portrait.mime === "image/jpeg" || portrait.mime === "image/png")) {
    const bytes = Buffer.from(portrait.dataBase64, "base64");
    const face = portrait.mime === "image/png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    page.drawImage(face, { x: 40, y: 564, width: 112, height: 142 });
  } else page.drawText("No photo", { x: 68, y: 630, size: 9, font, color: ink });
  page.drawRectangle({ x: 180, y: 560, width: 380, height: 72, color: rgb(0.07, 0.12, 0.16) });
  for (let i = 0; i < 24; i += 1) {
    page.drawRectangle({ x: 180 + i * 16, y: 624, width: 16, height: 8, color: [rgb(0.49, 0.91, 1), rgb(0.78, 0.71, 1), rgb(0.99, 0.82, 0.09), rgb(1, 0.62, 0.78), rgb(0.49, 1, 0.89)][i % 5] });
  }
  page.drawText("VALIDITY   FROM - TO", { x: 190, y: 610, size: 8, font: bold, color: white });
  page.drawText(safe(doualaLabel(t.startsAt)).slice(0, 28), { x: 190, y: 592, size: 11, font: bold, color: yellow });
  page.drawText("-", { x: 190, y: 580, size: 10, font: bold, color: white });
  page.drawText(safe(doualaLabel(t.expiresAt)).slice(0, 28), { x: 190, y: 566, size: 11, font: bold, color: white });
  page.drawText(safe(t.idNumber || t.idMasked || ""), { x: 400, y: 592, size: 9, font: bold, color: white });
  page.drawText("Issued " + safe(doualaLabel(t.issuedAt)).slice(0, 22), { x: 400, y: 574, size: 8, font, color: yellow });
  kit.letters.forEach((letter, index) => {
    const x = 36 + index * 42;
    page.drawRectangle({ x, y: 520, width: 36, height: 42, color: ink });
    page.drawText(letter, { x: x + 12, y: 536, size: 14, font: bold, color: yellow });
  });
  page.drawText(`STAR 5 on red only    WAV ${kit.waves}    ${kit.leftSerial}  ${kit.rightSerial}`, { x: 36, y: 500, size: 8, font: bold, color: ink });
  page.drawText(`Issuer Douala Port Security    Status ${safe(t.status)}    ${safe(fcfa(t.amount))}`, { x: 36, y: 482, size: 8, font, color: ink });
  page.drawText(safe(`${t.method === "mtn" ? "MTN MoMo" : "Orange Money"} ${t.paymentReference}`), { x: 36, y: 468, size: 8, font, color: ink });
  if (t.companyName) page.drawText(`Company ${safe(t.companyName)}`, { x: 36, y: 454, size: 8, font, color: ink });
  if (t.vehiclePlate) {
    const plate = safe(t.vehiclePlate);
    const pcheck = t.plateCheck ? safe(t.plateCheck) : "";
    page.drawRectangle({ x: 270, y: 444, width: 116, height: 26, borderColor: ink, borderWidth: 1.2, color: yellow });
    page.drawText("PLATE", { x: 274, y: 462, size: 6, font: bold, color: ink });
    page.drawText(plate, { x: 274, y: 450, size: 10, font: bold, color: ink });
    if (pcheck) page.drawText(pcheck, { x: 350, y: 450, size: 7, font: bold, color: ink });
    page.drawText(Array.from({ length: 4 }, () => plate).join("  ").slice(0, 42), { x: 272, y: 446, size: 4, font, color: ink });
  }
  page.drawRectangle({ x: 400, y: 250, width: 156, height: 156, color: white, borderColor: green, borderWidth: 3 });
  page.drawImage(qr, { x: 408, y: 258, width: 140, height: 140 });
  page.drawText("Show this code at the gate.", { x: 36, y: 360, size: 11, font: bold, color: ink });
  page.drawText("The six seals must spell the control.", { x: 36, y: 344, size: 9, font, color: ink });
  page.drawText("Flag order is green, red, yellow.", { x: 36, y: 330, size: 9, font, color: ink });
  page.drawText("The star has five points and sits on red.", { x: 36, y: 316, size: 9, font, color: ink });
  page.drawText(`Wave count ${kit.waves}. Serial halves join to the reference.`, { x: 36, y: 302, size: 9, font, color: ink });
  page.drawText(safe(t.assumption).slice(0, 110), { x: 36, y: 280, size: 8, font, color: ink });
  page.drawText(Array.from({ length: 6 }, () => `${t.reference} ${t.vehiclePlate ?? ""}`.trim()).join(" ").slice(0, 90), { x: 36, y: 40, size: 7, font, color: green });
  const b64 = Buffer.from(await doc.save()).toString("base64");
  return { ok: true as const, filename: `${t.reference}.pdf`, pdfBase64: b64 };
}

async function staffByUser(userId: any) {
	const sql = await getSql();
	const rows = await sql`select s.*, c.name_en as checkpoint_name from staff_profiles s
    left join checkpoints c on c.id = s.checkpoint_id where s.user_id = ${userId}`;
	const users = await sql`select id, email, name from "user" where id = ${userId}`;
	const count = await sql`select count(*)::int as n from staff_profiles where role = 'super_admin'`;
	const row = rows[0];
	return {
		user: users[0] ? {
			id: String(users[0].id),
			email: String(users[0].email),
			name: String(users[0].name)
		} : null,
		profile: row ? {
			role: String(row.role),
			fullName: String(row.full_name),
			checkpointId: row.checkpoint_id == null ? null : String(row.checkpoint_id),
			checkpointName: row.checkpoint_name == null ? null : String(row.checkpoint_name),
			companyId: row.company_id == null ? null : String(row.company_id),
			shiftLabel: row.shift_label == null ? null : String(row.shift_label),
			active: Boolean(row.active),
			mfaConfirmed: Boolean(row.mfa_confirmed),
			stepUpUntil: row.step_up_until == null ? null : iso(row.step_up_until)
		} : null,
		superExists: num(count[0]?.n) > 0,
		paymentMode: row ? await activeMode(sql) : null
	};
}
async function requireStaff(userId: any, perm: any) {
	const access = await staffByUser(userId);
	if (!access.profile?.active || !access.profile.mfaConfirmed) throw new Error("Staff access is not active.");
	if (!can(access.profile.role, perm)) throw new Error("You do not have permission for this action.");
	return access;
}
async function claimSuper(userId: any, fullName: any, code: any = "") {
	const sql = await getSql();
	const required = process.env.PAD_BOOTSTRAP_CODE;
	if (!required && process.env.NODE_ENV === "production") {
		await audit(sql, userId, "staff.bootstrap_denied", userId, "denied", { reason: "no_bootstrap_code_configured" });
		return { ok: false as const, error: "Owner set-up is closed. Set PAD_BOOTSTRAP_CODE on the server to enrol the first super administrator." };
	}
	if (required) {
		if (limited(`bootstrap:${clientIp()}`, 5, 6e5)) return { ok: false as const, error: "Too many attempts." };
		const a = Buffer.from(String(code ?? ""));
		const b = Buffer.from(required);
		if (a.length !== b.length || !timingSafeEqual(a, b)) {
			await audit(sql, userId, "staff.bootstrap_denied", userId, "denied", {});
			return { ok: false as const, error: "The set-up code is not correct." };
		}
	}
	if (num((await sql`select count(*)::int as n from staff_profiles where role = 'super_admin'`)[0]?.n) > 0) return {
		ok: false as const,
		error: "A super administrator already exists."
	};
	await sql`insert into staff_profiles (user_id, role, full_name, active, mfa_confirmed) values (
    ${userId}, 'super_admin', ${fullName}, false, false
  ) on conflict (user_id) do nothing`;
	await audit(sql, userId, "staff.bootstrap", userId, "pending_mfa", {});
	return { ok: true as const };
}
async function enroll(userId: any) {
	const sql = await getSql();
	const rows = await sql`select * from staff_profiles where user_id = ${userId}`;
	if (!rows[0]) return {
		ok: false as const,
		error: "No staff profile."
	};
	if (rows[0].mfa_confirmed) return {
		ok: false as const,
		error: "MFA is already confirmed."
	};
	const { randomBase32, otpauthUrl } = await import("@/lib/pad/totp");
	const secret = randomBase32();
	await sql`update staff_profiles set mfa_secret = ${sealSecret(secret)} where user_id = ${userId}`;
	const users = await sql`select email from "user" where id = ${userId}`;
	const account = String(users[0]?.email ?? userId);
	return {
		ok: true as const,
		secret,
		qr: await qrDataUrl(otpauthUrl(secret, account)),
		account
	};
}
async function confirmMfa(userId: any, code: any) {
	const sql = await getSql();
	if (limited(`mfa:${userId}`, 8, 6e5)) return {
		ok: false as const,
		error: "Too many codes."
	};
	const rows = await sql`select mfa_secret from staff_profiles where user_id = ${userId}`;
	if (!rows[0]?.mfa_secret) return {
		ok: false as const,
		error: "Enroll MFA first."
	};
	const { matchTotp } = await import("@/lib/pad/totp");
	const step = matchTotp(openSecret(String(rows[0].mfa_secret)), code);
	if (step == null) return {
		ok: false as const,
		error: "Code not accepted."
	};
	await sql`update staff_profiles set mfa_last_counter = ${step} where user_id = ${userId}`;
	await sql`update staff_profiles set mfa_confirmed = true, active = true, step_up_until = now() + interval '12 hours' where user_id = ${userId}`;
	await audit(sql, userId, "staff.mfa_confirmed", userId, "ok", {});
	return { ok: true as const };
}
async function stepUp(userId: any, code: any) {
	const sql = await getSql();
	if (limited(`stepup:${userId}`, 5, 6e5)) {
		await audit(sql, userId, "staff.stepup_locked", userId, "locked", {});
		return { ok: false as const, error: "Too many codes. Wait 10 minutes." };
	}
	const rows = await sql`select mfa_secret, mfa_confirmed, mfa_last_counter from staff_profiles where user_id = ${userId}`;
	if (!rows[0]?.mfa_confirmed || !rows[0].mfa_secret) return {
		ok: false as const,
		error: "MFA is not enrolled."
	};
	const { matchTotp } = await import("@/lib/pad/totp");
	const step = matchTotp(openSecret(String(rows[0].mfa_secret)), code);
	if (step == null) return {
		ok: false as const,
		error: "Code not accepted."
	};
	if (rows[0].mfa_last_counter != null && step <= num(rows[0].mfa_last_counter)) return {
		ok: false as const,
		error: "This code was already used. Wait for the next code."
	};
	await sql`update staff_profiles set mfa_last_counter = ${step}, step_up_until = now() + interval '30 minutes' where user_id = ${userId}`;
	return { ok: true as const };
}
async function steppedUp(userId: any) {
	const until = (await staffByUser(userId)).profile?.stepUpUntil;
	if (!until || new Date(until).getTime() < Date.now()) throw new Error("Enter your MFA code again to continue.");
}
async function staffSetupNeeded() {
	const sql = await getSql();
	const n = num((await sql`select count(*)::int as n from staff_profiles where role = 'super_admin'`)[0]?.n);
	return { needed: ownerSetupIsOpen({ superAdminCount: n, bootstrapCode: process.env.PAD_BOOTSTRAP_CODE ?? "", nodeEnv: process.env.NODE_ENV ?? "development" }) };
}

async function createCredentialUser(email: string, password: string, name: string) {
	const sql = await getSql();
	const userId = randomBytes(16).toString("hex");
	const accId = randomBytes(16).toString("hex");
	const hash = await hashPassword(password);
	await sql`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
    values (${userId}, ${name}, ${email}, false, now(), now())`;
	await sql`insert into "account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
    values (${accId}, ${userId}, 'credential', ${userId}, ${hash}, now(), now())`;
	return userId;
}

async function assignStaff(actorId: any, input: any) {
	const access = await requireStaff(actorId, "staff");
	const role = access.profile?.role;
	if (!role || (!can(role, "staff") && role !== "super_admin")) throw new Error("You do not have permission for this action.");
	if (!(ROLES as readonly string[]).includes(input.role)) return { ok: false as const, error: "Unknown role." };
	// Only a super administrator may create administrators of the same rank.
	if ((input.role === "super_admin" || input.role === "system_admin") && role !== "super_admin") return {
		ok: false as const,
		error: "Only a super administrator can grant this role."
	};
	const sql = await getSql();
	const email = String(input.email).trim().toLowerCase();
	const users = await sql`select id from "user" where lower(email) = ${email}`;
	let created = false;
	let userId: string;
	if (users[0]) {
		userId = String(users[0].id);
	} else {
		const password = String(input.password ?? "");
		if (password.length < 8) return {
			ok: false as const,
			error: "Set a password (8+ characters) to create this staff account, or use an email that already has an account."
		};
		userId = await createCredentialUser(email, password, String(input.fullName));
		created = true;
	}
	if (userId === actorId && input.role !== role) return {
		ok: false as const,
		error: "You cannot change your own role."
	};
	await sql`insert into staff_profiles (user_id, role, full_name, checkpoint_id, active, mfa_confirmed)
    values (${userId}, ${input.role}, ${input.fullName}, ${input.checkpointId ?? null}, false, false)
    on conflict (user_id) do update set role = ${input.role}, full_name = ${input.fullName},
      checkpoint_id = ${input.checkpointId ?? null}, active = staff_profiles.mfa_confirmed`;
	await audit(sql, actorId, "staff.role_assigned", userId, "ok", { role: input.role, created });
	return { ok: true as const, created };
}
async function listStaff(actorId: any) {
	await requireStaff(actorId, "staff");
	return (await (await getSql())`select s.user_id, s.role, s.full_name, s.active, s.mfa_confirmed, s.checkpoint_id, u.email
    from staff_profiles s join "user" u on u.id = s.user_id order by s.created_at`).map((r) => ({
		userId: String(r.user_id),
		role: String(r.role),
		fullName: String(r.full_name),
		active: Boolean(r.active),
		mfaConfirmed: Boolean(r.mfa_confirmed),
		checkpointId: r.checkpoint_id == null ? null : String(r.checkpoint_id),
		email: String(r.email)
	}));
}
async function revokeUserSessions(actorId: any, targetUserId: any) {
	await requireStaff(actorId, "staff");
	await steppedUp(actorId);
	const sql = await getSql();
	await sql`delete from "session" where "userId" = ${targetUserId}`;
	await audit(sql, actorId, "session.revoked", targetUserId, "ok", {});
	return { ok: true as const };
}
async function dashboard(actorId: any) {
	await requireStaff(actorId, "dashboard");
	const sql = await getSql();
	const mode = await activeMode(sql);
	const envList = mode === "live" ? ["live"] : mode === "api_test" ? ["api_test"] : ["simulation", "operational"];
	const envSql = `environment in (${envList.map((e) => `'${e}'`).join(",")})`;
	const [stats, trend, methods, categories, movements] = await Promise.all([
		sql.query(`select
      (select coalesce(sum(total),0)::int from orders where status = 'paid' and ${envSql}) as sales,
      (select coalesce(sum(total),0)::int from orders where status = 'paid' and ${envSql}
        and (created_at at time zone 'Africa/Douala')::date = (now() at time zone 'Africa/Douala')::date) as today,
      (select coalesce(sum(total),0)::int from orders where status = 'paid' and environment = 'live') as live,
      (select count(*)::int from tickets) as tickets,
      (select count(*)::int from tickets where status = 'issued' and expires_at > now()) as active_tickets,
      (select count(*)::int from tickets where expires_at <= now()) as expired,
      (select count(*)::int from payments where status = 'succeeded') as paid,
      (select count(*)::int from payments where status = 'pending') as pending,
      (select count(*)::int from payments where status in ('failed','timeout','cancelled','amount_mismatch')) as failed,
      (select count(*)::int from parking_sessions where status in ('active','scheduled')) as parking_active,
      (select count(*)::int from parking_sessions where status in ('active','scheduled') and expires_at < now()) as parking_overdue,
      (select count(*)::int from access_events where kind = 'entry' and result = 'authorized') as entries,
      (select count(*)::int from access_events where kind = 'exit' and result = 'authorized') as exits,
      (select count(*)::int from access_events where kind in ('entry','exit') and result = 'denied') as denied,
      (select count(*)::int from incidents where status = 'open') as incidents,
      (select count(*)::int from staff_profiles where role = 'security_agent' and active = true) as agents`),
		sql.query(`
      select to_char(created_at at time zone 'Africa/Douala', 'DD Mon') as day, coalesce(sum(total),0)::int as total
      from orders where status = 'paid' and ${envSql} and created_at > now() - interval '7 days'
      group by 1, created_at::date order by created_at::date`),
		sql`select method, count(*)::int as n from payments where status = 'succeeded' group by method`,
		sql.query(`select category_slug as slug, count(*)::int as n from tickets where ${envSql} group by category_slug`),
		sql`
      select a.created_at, a.kind, a.result, t.reference, t.holder_name, coalesce(c.name_en, '') as gate
      from access_events a
      join tickets t on t.id = a.ticket_id
      left join checkpoints c on c.id = a.checkpoint_id
      where a.kind in ('entry','exit')
      order by a.created_at desc limit 8`,
	]);
	const row = stats[0] ?? {};
	const sales = num(row.sales);
	const today = num(row.today);
	const live = num(row.live);
	return {
		paymentMode: mode,
		liveRevenue: live,
		simulatedCollections: mode === "simulation" ? sales : 0,
		testCollections: mode === "api_test" ? sales : 0,
		todaySimulated: today,
		accessSales: sales,
		todaySales: today,
		tickets: num(row.tickets),
		activeTickets: num(row.active_tickets),
		expired: num(row.expired),
		paid: num(row.paid),
		pending: num(row.pending),
		failed: num(row.failed),
		parkingActive: num(row.parking_active),
		parkingOverdue: num(row.parking_overdue),
		entries: num(row.entries),
		exits: num(row.exits),
		denied: num(row.denied),
		incidents: num(row.incidents),
		agents: num(row.agents),
		trend: trend.map((r) => ({
			day: String(r.day),
			total: num(r.total)
		})),
		methods: methods.map((r) => ({
			method: String(r.method),
			n: num(r.n)
		})),
		categories: categories.map((r) => ({
			slug: String(r.slug),
			n: num(r.n)
		})),
		note: "",
		movements: movements.map((r) => ({
			at: iso(r.created_at),
			kind: String(r.kind),
			result: String(r.result),
			reference: String(r.reference),
			holder: String(r.holder_name),
			gate: String(r.gate)
		})),
	};
}
async function listTickets(actorId: any, q: any) {
	await requireStaff(actorId, "tickets");
	const sql = await getSql();
	const like = `%${q.trim().replace(/[\\%_]/g, (c: string) => `\\${c}`)}%`;
	return (await sql`select t.reference, t.holder_name, t.item_name_en, t.amount, t.environment, t.status, t.expires_at, t.vehicle_plate, t.created_at, t.open_entry,
      e.kind as last_kind, e.result as last_result
    from tickets t
    left join lateral (
      select kind, result from access_events
      where ticket_id = t.id and kind in ('entry','exit')
      order by created_at desc limit 1
    ) e on true
    where t.reference ilike ${like} or t.holder_name ilike ${like} or coalesce(t.vehicle_plate,'') ilike ${like}
    order by t.created_at desc limit 50`).map((r) => ({
		reference: String(r.reference),
		holder: String(r.holder_name),
		item: String(r.item_name_en),
		amount: num(r.amount),
		environment: String(r.environment),
		status: String(r.status),
		expiresAt: iso(r.expires_at),
		plate: r.vehicle_plate == null ? null : String(r.vehicle_plate),
		createdAt: iso(r.created_at),
		openEntry: Boolean(r.open_entry),
		lastKind: r.last_kind == null ? null : String(r.last_kind),
		lastResult: r.last_result == null ? null : String(r.last_result)
	}));
}
async function listPayments(actorId: any) {
	await requireStaff(actorId, "finance");
	return (await (await getSql())`
    select p.id, o.reference as order_ref, p.provider_ref, o.holder_name, o.tariff_snapshot->>'nameEn' as item,
      p.amount, p.method, p.environment, p.status, p.created_at, p.reason
    from payments p join orders o on o.id = p.order_id
    order by p.created_at desc limit 80`).map((r) => ({
		id: String(r.id),
		orderRef: String(r.order_ref),
		providerRef: r.provider_ref == null ? null : String(r.provider_ref),
		holder: String(r.holder_name),
		item: r.item == null ? "" : String(r.item),
		amount: num(r.amount),
		method: String(r.method),
		environment: String(r.environment),
		status: String(r.status),
		reason: r.reason == null ? null : String(r.reason),
		createdAt: iso(r.created_at),
		reconciliation: r.status === "succeeded" ? "matched" : r.status === "pending" ? "unreconciled" : "not_collected"
	}));
}
async function listParking(actorId: any) {
	await requireStaff(actorId, "parking");
	return (await (await getSql())`select * from parking_sessions order by created_at desc limit 80`).map((r) => ({
		id: String(r.id),
		plate: String(r.plate),
		category: String(r.category_name),
		enteredAt: r.entered_at == null ? null : iso(r.entered_at),
		expiresAt: iso(r.expires_at),
		amountPaid: num(r.amount_paid),
		extraDue: num(r.extra_due),
		extraUnit: num(r.extra_unit),
		status: new Date(iso(r.expires_at)).getTime() < Date.now() && r.status !== "completed" ? "overdue" : String(r.status)
	}));
}
async function paymentCenter(actorId: any) {
	await requireStaff(actorId, "payments");
	const sql = await getSql();
	const env = await activeMode(sql);
	const live = env === "live";
	const counts = await sql`select environment, count(*)::int as n from payments group by environment`;
	const secrets = await sql`select environment, api_key_masked, merchant_id, updated_at, secret_cipher is not null as has_secret from payment_secrets`;
	const map: Record<string, number> = {};
	for (const c of counts) map[String(c.environment)] = num(c.n);
	return {
		active: env,
		liveEnabled: live,
		counts: map,
		simulation: { outcome: String((await setting(sql, "simulation.default_outcome")).outcome ?? "success") },
		providerAvailable: { available: Boolean((await setting(sql, "simulation.provider_available")).available ?? true) },
		responseMs: { ms: num((await setting(sql, "simulation.response_ms")).ms ?? 700) },
		delayMs: { ms: num((await setting(sql, "simulation.delay_ms")).ms ?? 15e3) },
		secrets: secrets.map((s) => ({
			environment: String(s.environment),
			apiKeyMasked: s.api_key_masked == null ? null : String(s.api_key_masked),
			merchantId: s.merchant_id == null ? null : String(s.merchant_id),
			hasSecret: Boolean(s.has_secret),
			updatedAt: iso(s.updated_at)
		})),
		provider: "smobilpay",
		devTools: devToolsEnabled()
	};
}
async function saveSimulation(actorId: any, input: any) {
	await requireStaff(actorId, "payments");
	const sql = await getSql();
	await sql`update app_settings set value = ${JSON.stringify({ outcome: input.outcome })}::jsonb, updated_at = now() where key = 'simulation.default_outcome'`;
	await sql`update app_settings set value = ${JSON.stringify({ ms: input.responseMs })}::jsonb, updated_at = now() where key = 'simulation.response_ms'`;
	await sql`update app_settings set value = ${JSON.stringify({ ms: input.delayMs })}::jsonb, updated_at = now() where key = 'simulation.delay_ms'`;
	await sql`update app_settings set value = ${JSON.stringify({ available: input.providerAvailable })}::jsonb, updated_at = now() where key = 'simulation.provider_available'`;
	await audit(sql, actorId, "payment.simulation_settings", "simulation", "ok", { outcome: input.outcome });
	return { ok: true as const };
}
const SIG_DEFAULT = { name: "", titleEn: "Head of Douala Port Security", titleFr: "Chef de la Sûreté du Port de Douala" };
const SIG_KEY = "card.signature";
function sigText(v: any, max: number, fallback: string) {
	const s = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
	return s || fallback;
}
/** Public: the text under the signature on the card back, and whether a scanned image is set. */
async function getCardSignature() {
	const sql = await getSql();
	const s = await setting(sql, SIG_KEY);
	return {
		name: sigText(s.name, 60, ""),
		titleEn: sigText(s.titleEn, 80, SIG_DEFAULT.titleEn),
		titleFr: sigText(s.titleFr, 80, SIG_DEFAULT.titleFr),
		hasImage: Boolean(s.data),
		v: Number(s.v ?? 0),
	};
}
async function cardSignatureImage() {
	const sql = await getSql();
	const s = await setting(sql, SIG_KEY);
	if (!s.data || !s.mime) return null;
	return { mime: String(s.mime), bytes: new Uint8Array(Buffer.from(String(s.data), "base64")) };
}
/** Admin: update the signature details and/or the scanned image. Needs the "settings" permission. */
async function saveCardSignature(actorId: any, input: any) {
	await requireStaff(actorId, "settings");
	const sql = await getSql();
	const cur = await setting(sql, SIG_KEY);
	const next: any = {
		name: sigText(input.name, 60, ""),
		titleEn: sigText(input.titleEn, 80, SIG_DEFAULT.titleEn),
		titleFr: sigText(input.titleFr, 80, SIG_DEFAULT.titleFr),
		mime: cur.mime ?? null,
		data: cur.data ?? null,
		v: Number(cur.v ?? 0) + 1,
	};
	if (input.removeImage) { next.mime = null; next.data = null; }
	if (input.imageBase64 && input.imageMime) {
		if (!(SIGNATURE_MIMES as readonly string[]).includes(input.imageMime)) throw new Error("Use a PNG, JPEG or WebP image.");
		const raw = new Uint8Array(Buffer.from(String(input.imageBase64), "base64"));
		const cleaned = sanitizeSignatureImage(raw, input.imageMime);
		next.mime = input.imageMime;
		next.data = Buffer.from(cleaned).toString("base64");
	}
	await sql`insert into app_settings (key, value) values (${SIG_KEY}, ${JSON.stringify(next)}::jsonb)
    on conflict (key) do update set value = excluded.value, updated_at = now()`;
	await audit(sql, actorId, "card.signature", "signature", "ok", { image: Boolean(next.data), changedImage: Boolean(input.imageBase64) || Boolean(input.removeImage) });
	return { ok: true as const, hasImage: Boolean(next.data), v: next.v };
}
async function suspendPurchases(actorId: any, open: any) {
	await requireStaff(actorId, "payments");
	const sql = await getSql();
	await sql`update app_settings set value = ${JSON.stringify({ open })}::jsonb, updated_at = now() where key = 'maintenance.purchases_open'`;
	await audit(sql, actorId, open ? "payments.resumed" : "payments.suspended", "purchases", "ok", {});
	return { ok: true as const };
}
async function setCheckpointMode(actorId: any, mode: any) {
	await requireStaff(actorId, "checkpoints");
	const sql = await getSql();
	await sql`update app_settings set value = ${JSON.stringify({ mode })}::jsonb, updated_at = now() where key = 'operations.checkpoint_mode'`;
	await audit(sql, actorId, "checkpoint.mode", mode, "ok", {});
	return { ok: true as const };
}
async function listCheckpoints(actorId: any) {
	await requireStaff(actorId, "checkpoints");
	const sql = await getSql();
	const access = await staffByUser(actorId);
	return {
		mode: String((await setting(sql, "operations.checkpoint_mode")).mode ?? "production"),
		canEdit: can(access.profile?.role, "gates"),
		categories: await categorySlugs(sql),
		checkpoints: (await listGates(sql)).map((g) => ({ ...g, synthetic: false }))
	};
}
/** Create or edit a gate or checkpoint. Deactivating keeps staff links and reports how many are affected. */
async function saveCheckpoint(actorId: any, input: any) {
	await requireStaff(actorId, "gates");
	const sql = await getSql();
	const res = await saveGate(sql, input);
	signingCache.__padZones = undefined;
	await audit(sql, actorId, input?.id ? "checkpoint.edit" : "checkpoint.create", res.ok ? res.id : String(input?.code ?? ""), res.ok ? "ok" : "denied", res.ok ? { code: String(input?.code ?? "").slice(0, 20), status: String(input?.status ?? "") } : { error: res.error });
	return res;
}
async function setCheckpointStatus(actorId: any, id: any, status: "operational" | "inactive") {
	await requireStaff(actorId, "gates");
	const sql = await getSql();
	const res = await setGateStatus(sql, String(id), status);
	signingCache.__padZones = undefined;
	await audit(sql, actorId, status === "inactive" ? "checkpoint.deactivate" : "checkpoint.reactivate", String(id), res.ok ? "ok" : "denied", res.ok ? { staffAffected: res.staffAffected } : { error: res.error });
	return res;
}
function objArray(v: any) {
	if (Array.isArray(v)) return v.map(String);
	if (typeof v === "string") try {
		const parsed = JSON.parse(v);
		return Array.isArray(parsed) ? parsed.map(String) : [];
	} catch {
		return [];
	}
	return [];
}
function snapOf(row: any) {
	return {
		environment: String(row.environment),
		status: String(row.status),
		expiresAt: iso(row.expires_at),
		usesRemaining: num(row.uses_remaining),
		entryMode: String(row.entry_mode),
		paymentStatus: String(row.status) === "reversed" ? "reversed" : "succeeded",
		openEntry: Boolean(row.open_entry)
	};
}
async function verifyTicket(actorId: any, query: any, networkOk: any) {
	const access = await requireStaff(actorId, "security");
	const sql = await getSql();
	const mode = String((await setting(sql, "operations.checkpoint_mode")).mode ?? "production");
	const raw = query.trim();
	await ensureCardKit(sql);
	const token = raw.startsWith("PAD1.") ? raw.slice(5) : "";
	const parsed = parseTicketQr(raw);
	let rows = [];
	if (token) rows = await sql`select * from tickets where token_hash = ${createHash("sha256").update(token).digest("hex")}`;
	else rows = await sql`select * from tickets where reference = ${parsed.reference ?? referenceFromScan(raw)}`;
	const ticket = rows[0] ?? null;
	const signed = (parsed.format === "pad3" && !ticket)
		? { reference: parsed.reference, signature: "absent" as const }
		: checkSignature(raw, ticket ? ticketWindowOf(ticket) : undefined);
	if (signed.signature === "invalid") {
		// Forged or altered QR: the reference may be real, the signature is not.
		await sql`insert into incidents (id, ticket_ref, checkpoint_id, agent_id, summary) values (
      ${`inc_${randomBytes(5).toString("hex")}`}, ${signed.reference}, ${access.profile?.checkpointId ?? null}, ${actorId}, 'forged_qr_signature'
    )`;
		await audit(sql, actorId, "access.forged_qr", String(signed.reference), "rejected", {});
		return {
			screen: "red" as Screen,
			code: "forged_signature",
			signature: "invalid" as const,
			checkpointMode: mode,
			checkpointName: access.profile?.checkpointName ?? null,
			ticket: null
		};
	}
	const checkpointId = access.profile?.checkpointId ?? null;
	let allows = false;
	if (checkpointId && ticket) {
		const cp = (await sql`select allowed, status from checkpoints where id = ${checkpointId}`)[0];
		allows = isGateLive(cp?.status) && objArray(cp?.allowed).includes(String(ticket.category_slug));
	}
	const decision = evaluateScan((ticket ? snapOf(ticket) : null) as any, {
		now: (/* @__PURE__ */ new Date()).toISOString(),
		checkpointMode: mode as "production" | "demonstration",
		paymentMode: await activeMode(sql),
		checkpointKnown: Boolean(checkpointId) || access.profile?.role === "super_admin" || access.profile?.role === "security_supervisor",
		checkpointAllows: access.profile?.role === "super_admin" || access.profile?.role === "security_supervisor" ? true : allows,
		networkOk
	});
	if (ticket) await sql`insert into access_events (ticket_id, kind, agent_id, checkpoint_id, result) values (
      ${String(ticket.id)}, 'scan', ${actorId}, ${checkpointId}, ${decision.code}
    )`;
	return {
		screen: decision.screen as Screen,
		code: decision.code,
		signature: signed.signature,
		control: ticket ? controlFor(String(ticket.reference)) : null,
		checkpointMode: mode,
		checkpointName: access.profile?.checkpointName ?? null,
		ticket: ticket ? {
			id: String(ticket.id),
			reference: String(ticket.reference),
			holderName: String(ticket.holder_name),
			itemEn: String(ticket.item_name_en),
			itemFr: String(ticket.item_name_fr),
			amount: num(ticket.amount),
			method: String(ticket.method),
			status: String(ticket.status),
			environment: String(ticket.environment),
			watermark: ticket.watermark == null ? null : String(ticket.watermark),
			expiresAt: iso(ticket.expires_at),
			startsAt: iso(ticket.starts_at),
			idMasked: ticket.id_last4 ? `······${ticket.id_last4}` : null,
			idNumber: ticket.id_number == null ? null : String(ticket.id_number),
			idType: ticket.id_type == null ? null : String(ticket.id_type),
			hasIdentity: Boolean(ticket.id_hmac),
			vehiclePlate: ticket.vehicle_plate == null ? null : String(ticket.vehicle_plate),
			plateCheck: ticket.vehicle_plate && signingCache.__padSignKey ? plateCheck(signingCache.__padSignKey, String(ticket.reference), String(ticket.vehicle_plate)) : null,
			seal: sealFor(ticket),
			...vehicleDto(ticket),
			categorySlug: ticket.category_slug == null ? null : String(ticket.category_slug),
			photoId: ticket.photo_id == null ? null : String(ticket.photo_id),
			entryMode: String(ticket.entry_mode),
			openEntry: Boolean(ticket.open_entry),
			usesRemaining: num(ticket.uses_remaining)
		} : null
	};
}
async function authorize(actorId: any, input: any) {
	const access = await requireStaff(actorId, "security");
	const sql = await getSql();
	const ticket = (await sql`select * from tickets where id = ${input.ticketId}`)[0];
	if (!ticket) return {
		ok: false as const,
		error: "Ticket not found.",
		screen: "red" as const,
		code: "not_found"
	};
	if (input.deny) {
		await sql`insert into access_events (ticket_id, kind, agent_id, checkpoint_id, result)
      values (${String(ticket.id)}, ${input.kind}, ${actorId}, ${access.profile?.checkpointId ?? null}, 'denied')`;
		await audit(sql, actorId, input.kind === "exit" ? "access.exit_denied" : "access.entry_denied", String(ticket.reference), "denied", {});
		return { ok: true as const, screen: "red" as const, code: "denied" };
	}
	const verified = await verifyTicket(actorId, String(ticket.reference), true);
	if (verified.screen === "red") return {
		ok: false as const,
		error: verified.code,
		screen: "red" as const,
		code: verified.code
	};
	const typedId = String(input.idNumber ?? "").trim();
	const idCheck = typedId
		? evaluateIdentity({
			hasIdentity: Boolean(ticket.id_hmac),
			idProvided: true,
			matches: Boolean(ticket.id_hmac && idHmac(await pepper(sql), typedId) === String(ticket.id_hmac)),
			inspected: true
		})
		: { ok: true as const, screen: "green" as const, code: "identity_not_required" };
	const typedPlate = String(input.plate ?? "").trim();
	const plateCheck = typedPlate
		? evaluatePlate({
			expected: ticket.vehicle_plate == null ? null : String(ticket.vehicle_plate),
			observed: typedPlate
		})
		: { ok: true as const, screen: "green" as const, code: "vehicle_not_required" };
	if (!idCheck.ok || !plateCheck.ok) {
		const code = !idCheck.ok ? idCheck.code : plateCheck.code;
		const screen = !idCheck.ok ? idCheck.screen : plateCheck.screen;
		await sql`insert into access_events (ticket_id, kind, agent_id, checkpoint_id, identity_result, vehicle_result, result)
      values (${String(ticket.id)}, ${input.kind}, ${actorId}, ${access.profile?.checkpointId ?? null}, ${idCheck.code}, ${plateCheck.code}, ${code})`;
		if (code === "identity_mismatch" || code === "vehicle_mismatch") await sql`insert into incidents (id, ticket_ref, checkpoint_id, agent_id, summary) values (
        ${`inc_${randomBytes(5).toString("hex")}`}, ${String(ticket.reference)}, ${access.profile?.checkpointId ?? null},
        ${actorId}, ${code}
      )`;
		return {
			ok: false as const,
			error: code,
			screen: screen as Screen,
			code
		};
	}
	if (verified.screen !== "green") return {
		ok: false as const,
		error: verified.code,
		screen: verified.screen as Screen,
		code: verified.code
	};
	if (input.kind === "exit" && !ticket.open_entry && String(ticket.entry_mode) !== "parking") return {
		ok: false as const,
		error: "No open entry to close.",
		screen: "amber" as const,
		code: "exit_without_entry"
	};
	if (!(await sql`
    update tickets set
      uses_remaining = case
        when entry_mode = 'entry_exit' and ${input.kind} = 'exit' then uses_remaining - 1
        else uses_remaining end,
      status = case
        when entry_mode = 'entry_exit' and ${input.kind} = 'exit' then 'consumed'
        else status end,
      open_entry = case
        when ${input.kind} = 'entry' and entry_mode in ('entry_exit','parking','single','period') then true
        when ${input.kind} = 'exit' then false
        else open_entry end
    where id = ${input.ticketId}
      and (
        (entry_mode = 'single' and ${input.kind} = 'entry' and status in ('issued','active','consumed') and starts_at <= now() and expires_at > now())
        or (status in ('issued','active') and entry_mode = 'entry_exit' and ${input.kind} = 'entry' and open_entry = false and uses_remaining > 0)
        or (status in ('issued','active') and entry_mode = 'entry_exit' and ${input.kind} = 'exit' and open_entry = true)
        or (status in ('issued','active') and entry_mode = 'multi' and uses_remaining > 0 and ${input.kind} = 'entry')
        or (entry_mode = 'period' and status in ('issued','active') and starts_at <= now() and expires_at > now() and ${input.kind} = 'entry')
        or (entry_mode = 'period' and status in ('issued','active') and starts_at <= now() and expires_at > now() and ${input.kind} = 'exit' and open_entry = true)
        or (status in ('issued','active') and entry_mode = 'parking')
      )
    returning id`).length) return {
		ok: false as const,
		error: "Ticket could not be redeemed.",
		screen: "red" as const,
		code: "already_consumed"
	};
	if (String(ticket.entry_mode) === "multi" && input.kind === "entry") await sql`update tickets set uses_remaining = uses_remaining - 1,
      status = case when uses_remaining - 1 <= 0 then 'consumed' else 'active' end
      where id = ${input.ticketId}`;
	await sql`insert into access_events (ticket_id, kind, agent_id, checkpoint_id, identity_result, vehicle_result, result)
    values (${input.ticketId}, ${input.kind}, ${actorId}, ${access.profile?.checkpointId ?? null}, ${idCheck.code}, ${plateCheck.code}, 'authorized')`;
	if (String(ticket.entry_mode) === "parking") {
		if (input.kind === "entry") await sql`update parking_sessions set status = 'active', entered_at = coalesce(entered_at, now()) where ticket_id = ${input.ticketId}`;
		else {
			await sql`update parking_sessions set status = 'completed' where ticket_id = ${input.ticketId}`;
			await sql`update tickets set status = 'consumed', open_entry = false where id = ${input.ticketId}`;
		}
	}
	await audit(sql, actorId, input.kind === "entry" ? "access.entry" : "access.exit", String(ticket.reference), "authorized", {});
	return {
		ok: true as const,
		screen: "green" as const,
		code: "authorized"
	};
}
async function staffPhoto(actorId: any, photoId: any) {
	await requireStaff(actorId, "security");
	const rows = await (await getSql())`select mime, data_base64 from photos where id = ${photoId}`;
	if (!rows[0]) return null;
	return {
		mime: String(rows[0].mime),
		dataBase64: String(rows[0].data_base64)
	};
}
async function reportIncident(actorId: any, summary: any, ticketRef: any) {
	const access = await requireStaff(actorId, "security");
	const sql = await getSql();
	const id = `inc_${randomBytes(5).toString("hex")}`;
	await sql`insert into incidents (id, ticket_ref, checkpoint_id, agent_id, summary) values (
    ${id}, ${ticketRef ?? null}, ${access.profile?.checkpointId ?? null}, ${actorId}, ${summary.slice(0, 500)}
  )`;
	return {
		ok: true as const,
		id
	};
}
async function listIncidents(actorId: any) {
	await requireStaff(actorId, "incidents");
	return (await (await getSql())`select * from incidents order by created_at desc limit 50`).map((r) => ({
		id: String(r.id),
		ticketRef: r.ticket_ref == null ? null : String(r.ticket_ref),
		summary: String(r.summary),
		status: String(r.status),
		createdAt: iso(r.created_at)
	}));
}
async function entryLog(actorId: any, kind: any = null) {
	const access = await requireStaff(actorId, "security");
	const role = String(access.profile?.role ?? "");
	const wide = role === "super_admin" || role === "system_admin" || role === "security_supervisor";
	const only = kind === "entry" || kind === "exit" ? String(kind) : "";
	const sql = await getSql();
	const rows = only
		? await sql`
      select a.kind, a.result, a.identity_result, a.vehicle_result, a.created_at,
             t.reference, t.holder_name, t.vehicle_plate,
             coalesce(c.name_en, '') as gate, coalesce(s.full_name, '') as agent
      from access_events a
      join tickets t on t.id = a.ticket_id
      left join checkpoints c on c.id = a.checkpoint_id
      left join staff_profiles s on s.user_id = a.agent_id
      where a.kind = ${only} and (${wide} or a.agent_id = ${actorId})
      order by a.created_at desc limit 80`
		: await sql`
      select a.kind, a.result, a.identity_result, a.vehicle_result, a.created_at,
             t.reference, t.holder_name, t.vehicle_plate,
             coalesce(c.name_en, '') as gate, coalesce(s.full_name, '') as agent
      from access_events a
      join tickets t on t.id = a.ticket_id
      left join checkpoints c on c.id = a.checkpoint_id
      left join staff_profiles s on s.user_id = a.agent_id
      where ${wide} or a.agent_id = ${actorId}
      order by a.created_at desc limit 80`;
	return rows.map((r) => ({
		kind: String(r.kind),
		result: String(r.result),
		identity: r.identity_result == null ? "" : String(r.identity_result),
		vehicle: r.vehicle_result == null ? "" : String(r.vehicle_result),
		at: iso(r.created_at),
		reference: String(r.reference),
		holder: String(r.holder_name),
		plate: r.vehicle_plate == null ? "" : String(r.vehicle_plate),
		gate: String(r.gate),
		agent: String(r.agent)
	}));
}
async function supervision(actorId: any) {
	await requireStaff(actorId, "supervisor");
	const sql = await getSql();
	const checkpoints = await sql`select * from checkpoints order by sort, code`;
	const recent = await sql`
    select a.created_at, a.result, a.kind, t.reference, t.holder_name, t.vehicle_plate,
           coalesce(c.name_en, '') as gate, coalesce(s.full_name, '') as agent
    from access_events a
    join tickets t on t.id = a.ticket_id
    left join checkpoints c on c.id = a.checkpoint_id
    left join staff_profiles s on s.user_id = a.agent_id
    order by a.created_at desc limit 40`;
	const agents = await sql`select full_name, checkpoint_id, active, role from staff_profiles where role in ('security_agent','security_supervisor')`;
	return {
		checkpoints: checkpoints.map((c) => ({
			id: String(c.id),
			code: String(c.code),
			nameEn: String(c.name_en),
			nameFr: String(c.name_fr),
			kind: String(c.kind ?? "gate"),
			status: String(c.status),
			synthetic: true
		})),
		recent: recent.map((r) => ({
			at: iso(r.created_at),
			result: String(r.result),
			kind: String(r.kind),
			reference: String(r.reference),
			holder: String(r.holder_name),
			plate: r.vehicle_plate == null ? "" : String(r.vehicle_plate),
			checkpoint: String(r.gate),
			agent: String(r.agent)
		})),
		agents: agents.map((a) => ({
			name: String(a.full_name),
			checkpointId: a.checkpoint_id == null ? null : String(a.checkpoint_id),
			active: Boolean(a.active),
			role: String(a.role)
		}))
	};
}
async function listSupport(actorId: any) {
	await requireStaff(actorId, "support");
	return (await (await getSql())`select * from support_cases order by created_at desc limit 50`).map((r) => ({
		id: String(r.id),
		reference: String(r.reference),
		kind: String(r.kind),
		phone: r.phone == null ? null : String(r.phone),
		orderReference: r.order_reference == null ? null : String(r.order_reference),
		summary: String(r.summary),
		status: String(r.status),
		notes: r.notes == null ? "" : String(r.notes),
		createdAt: iso(r.created_at)
	}));
}
async function updateSupport(actorId: any, id: any, status: any, notes: any) {
	await requireStaff(actorId, "support");
	const sql = await getSql();
	await sql`update support_cases set status = ${status}, notes = ${notes}, assignee_id = ${actorId}, updated_at = now() where id = ${id}`;
	await audit(sql, actorId, "support.updated", id, status, {});
	return { ok: true as const };
}
async function requestRefund(actorId: any, orderReference: any, reason: any) {
	await requireStaff(actorId, "refunds");
	const sql = await getSql();
	const orders = await sql`select * from orders where reference = ${orderReference}`;
	if (!orders[0] || orders[0].status !== "paid") return {
		ok: false as const,
		error: "Only a paid order can be reviewed for refund."
	};
	const id = `rf_${randomBytes(6).toString("hex")}`;
	await sql`insert into refund_requests (id, order_id, amount, reason, requested_by) values (
    ${id}, ${String(orders[0].id)}, ${num(orders[0].total)}, ${reason}, ${actorId}
  )`;
	await audit(sql, actorId, "refund.requested", orderReference, "pending", {});
	return {
		ok: true as const,
		id
	};
}
async function decideRefund(actorId: any, id: any, approve: any) {
	await requireStaff(actorId, "refunds");
	await steppedUp(actorId);
	const sql = await getSql();
	const rows = await sql`select * from refund_requests where id = ${id}`;
	if (!rows[0]) return {
		ok: false as const,
		error: "Request not found."
	};
	if (String(rows[0].requested_by) === actorId) return {
		ok: false as const,
		error: "You cannot approve your own refund request."
	};
	if (String(rows[0].status) !== "requested") return {
		ok: false as const,
		error: "Request is already decided."
	};
	if (!approve) {
		await sql`update refund_requests set status = 'rejected', approved_by = ${actorId} where id = ${id}`;
		await audit(sql, actorId, "refund.rejected", id, "rejected", {});
		return { ok: true as const };
	}
	await sql`update refund_requests set status = 'approved_manual', approved_by = ${actorId} where id = ${id}`;
	await sql`update orders set status = 'refund_approved' where id = ${String(rows[0].order_id)}`;
	await sql`update tickets set status = 'revoked', watermark = 'REVOKED — refund approved' where order_id = ${String(rows[0].order_id)}`;
	await audit(sql, actorId, "refund.approved", id, "manual", { note: "Smobilpay refund API was not called. Provider refund remains NOT TESTED." });
	return {
		ok: true as const,
		providerRefund: "NOT TESTED"
	};
}
async function listRefunds(actorId: any) {
	await requireStaff(actorId, "refunds");
	return (await (await getSql())`select r.*, o.reference from refund_requests r join orders o on o.id = r.order_id order by r.created_at desc limit 40`).map((r) => ({
		id: String(r.id),
		orderReference: String(r.reference),
		amount: num(r.amount),
		reason: String(r.reason),
		status: String(r.status),
		requestedBy: String(r.requested_by),
		approvedBy: r.approved_by == null ? null : String(r.approved_by)
	}));
}
async function listAudit(actorId: any) {
	await requireStaff(actorId, "audit");
	return (await (await getSql())`select a.id, a.actor, a.action, a.record_ref, a.outcome, a.created_at,
      coalesce(s.full_name, u.email, '') as actor_name
    from audit_logs a
    left join staff_profiles s on s.user_id = a.actor
    left join "user" u on u.id = a.actor
    order by a.id desc limit 80`).map((r) => ({
		id: num(r.id),
		actor: r.actor == null ? null : String(r.actor),
		actorName: String(r.actor_name ?? ""),
		action: String(r.action),
		recordRef: r.record_ref == null ? null : String(r.record_ref),
		outcome: String(r.outcome),
		at: iso(r.created_at)
	}));
}
async function health(actorId: any) {
	await requireStaff(actorId, "health");
	const sql = await getSql();
	const ping = await sql`select 1 as ok`;
	const moto = await previewQuote({ tariffItemId: "ti_moto" });
	return {
		paymentMode: await activeMode(sql),
		paymentProvider: await (async () => {
			const m = await activeMode(sql);
			if (m === "simulation") return "Smobilpay not connected";
			const row = (await sql`select last_test_ok, last_test_at from payment_secrets where environment = ${m}`)[0];
			return `Smobilpay ${m === "live" ? "live" : "sandbox"} · last connection test: ${row?.last_test_at ? `${row.last_test_ok ? "passed" : "FAILED"} ${iso(row.last_test_at)}` : "never"}`;
		})(),
		openPayments: num((await sql`select count(*)::int as n from payments where provider = 'smobilpay' and status in ('initiated','pending','timeout')`)[0]?.n),
		notificationProvider: "In-app records only (no SMS gateway configured)",
		database: ping[0] ? (process.env.DATABASE_URL ? "connected (Postgres)" : "connected (embedded — development only)") : "down",
		config: [
			{ name: "NODE_ENV=production", ok: process.env.NODE_ENV === "production" },
			{ name: "DATABASE_URL (managed Postgres)", ok: Boolean(process.env.DATABASE_URL) },
			{ name: "PAD_DATA_KEY", ok: dataKeyConfigured() },
			{ name: "PAD_SIGNING_KEY", ok: (envVar("PAD_SIGNING_KEY")?.length ?? 0) >= 16 },
			{ name: "BETTER_AUTH_SECRET", ok: Boolean(envVar("BETTER_AUTH_SECRET")) },
			{ name: "PAD_PUBLIC_URL (Smobilpay callback)", ok: Boolean(envVar("PAD_PUBLIC_URL")) },
			{ name: "PAD_DEV_TOOLS off", ok: !devToolsEnabled() },
		],
		backup: process.env.DATABASE_URL ? "Managed by the Postgres provider. Verify point-in-time restore as part of the deployment checklist." : "Embedded development database: not backed up.",
		motoPriceOk: Boolean(moto.ok && moto.quote && moto.quote.total === 1500),
		purchasesOpen: Boolean((await setting(sql, "maintenance.purchases_open")).open ?? true)
	};
}
const PRICE_FIELDS = [["priceDay", "price_day"], ["priceWeek", "price_week"], ["priceMonth", "price_month"]] as const;
async function proposeTariff(actorId: any, itemId: any, patch: any) {
	await requireStaff(actorId, "tariffs");
	const sql = await getSql();
	for (const [k] of PRICE_FIELDS) {
		const v = patch?.[k];
		if (v !== undefined && v !== null && (!Number.isInteger(v) || v < 0 || v > 5_000_000)) return { ok: false as const, error: "Prices are whole amounts in XAF." };
	}
	const id = `ap_${randomBytes(5).toString("hex")}`;
	await sql`insert into approval_requests (id, kind, payload, requested_by, reason) values (
    ${id}, 'tariff', ${JSON.stringify({
		itemId,
		patch
	})}::jsonb, ${actorId}, 'Tariff change'
  )`;
	await audit(sql, actorId, "tariff.proposed", itemId, "pending", {});
	return {
		ok: true as const,
		id
	};
}
async function decideTariff(actorId: any, requestId: any, approve: any) {
	await requireStaff(actorId, "tariffs");
	const sql = await getSql();
	const rows = await sql`select * from approval_requests where id = ${requestId}`;
	if (!rows[0]) return {
		ok: false as const,
		error: "Request not found."
	};
	if (String(rows[0].requested_by) === actorId) return {
		ok: false as const,
		error: "Maker cannot approve their own tariff change."
	};
	const payload = obj(rows[0].payload);
	if (!approve) {
		await sql`update approval_requests set status = 'rejected', approved_by = ${actorId} where id = ${requestId}`;
		return { ok: true as const };
	}
	const itemId = String(payload.itemId ?? "");
	const patch = obj(payload.patch);
	const current = await sql`select * from tariff_items where id = ${itemId}`;
	if (!current[0]) return {
		ok: false as const,
		error: "Tariff not found."
	};
	await sql`insert into tariff_history (item_id, version, snapshot, actor) values (
    ${itemId}, ${num(current[0].version)}, ${JSON.stringify(current[0])}::jsonb, ${actorId}
  )`;
	if (typeof patch.amountFlat === "number") await sql`update tariff_items set amount_flat = ${patch.amountFlat}, version = version + 1 where id = ${itemId}`;
	// Daily, weekly and monthly are separate stored prices. Nothing is multiplied.
	const priceSets: [string, number][] = [];
	for (const [k, col] of PRICE_FIELDS) if (typeof patch[k] === "number") priceSets.push([col, patch[k]]);
	if (priceSets.length) {
		const isPeriods = String(current[0].pricing) === "periods";
		for (const [col, v] of priceSets) {
			if (col === "price_day" && !isPeriods) await sql`update tariff_items set amount_flat = ${v}, version = version + 1 where id = ${itemId} and pricing = 'flat'`;
			else if (col === "price_day") await sql`update tariff_items set price_day = ${v}, version = version + 1 where id = ${itemId}`;
			else if (col === "price_week") await sql`update tariff_items set price_week = ${v}, version = version + 1 where id = ${itemId}`;
			else await sql`update tariff_items set price_month = ${v}, version = version + 1 where id = ${itemId}`;
		}
	}
	if (typeof patch.status === "string") await sql`update tariff_items set status = ${patch.status}, version = version + 1 where id = ${itemId}`;
	await sql`update approval_requests set status = 'approved', approved_by = ${actorId} where id = ${requestId}`;
	await audit(sql, actorId, "tariff.approved", itemId, "ok", {});
	return { ok: true as const };
}
async function listApprovals(actorId: any) {
	await requireStaff(actorId, "tariffs");
	return (await (await getSql())`select * from approval_requests order by created_at desc limit 30`).map((r) => {
		const payload = obj(r.payload);
		const patch = obj(payload.patch);
		return {
			id: String(r.id),
			kind: String(r.kind),
			status: String(r.status),
			requestedBy: String(r.requested_by),
			approvedBy: r.approved_by == null ? null : String(r.approved_by),
			itemId: payload.itemId == null ? "" : String(payload.itemId),
			amountFlat: typeof patch.amountFlat === "number" ? patch.amountFlat : null,
			priceDay: typeof patch.priceDay === "number" ? patch.priceDay : null,
			priceWeek: typeof patch.priceWeek === "number" ? patch.priceWeek : null,
			priceMonth: typeof patch.priceMonth === "number" ? patch.priceMonth : null,
			nextStatus: typeof patch.status === "string" ? patch.status : null
		};
	});
}
async function createCompany(actorId: any, name: any) {
	await requireStaff(actorId, "companies");
	const sql = await getSql();
	const id = `co_${randomBytes(5).toString("hex")}`;
	await sql`insert into companies (id, name, status) values (${id}, ${name}, 'approved')`;
	await audit(sql, actorId, "company.created", id, "ok", {});
	return {
		ok: true as const,
		id
	};
}
async function listCompanies(actorId: any) {
	const access = await staffByUser(actorId);
	if (!access.profile?.active || !access.profile.mfaConfirmed) throw new Error("Staff access is not active.");
	const sql = await getSql();
	if (access.profile.role === "company_admin") return (await sql`select * from companies where id = ${access.profile.companyId ?? ""}`).map(companyDto);
	if (!can(access.profile.role, "companies")) throw new Error("You do not have permission for this action.");
	return (await sql`select * from companies order by created_at desc limit 40`).map(companyDto);
}
function companyDto(r: any) {
	return {
		id: String(r.id),
		name: String(r.name),
		status: String(r.status)
	};
}
async function addVehicle(actorId: any, companyId: any, plate: any, category: any, details: Record<string, any> = {}) {
	const access = await requireStaff(actorId, "fleet");
	if (access.profile?.role === "company_admin" && access.profile.companyId !== companyId) throw new Error("You cannot edit another company.");
	const sql = await getSql();
	const id = `vh_${randomBytes(5).toString("hex")}`;
	await sql`insert into vehicles (id, company_id, plate, category, vehicle_type, make, model, colour, axles, gross_kg, length_m)
		values (${id}, ${companyId}, ${normalizePlate(plate)}, ${category}, ${details.vehicleType ?? null}, ${details.vehicleMake ?? null}, ${details.vehicleModel ?? null},
		${details.vehicleColour ?? null}, ${details.vehicleAxles ?? null}, ${details.vehicleGrossKg ?? null}, ${details.vehicleLengthM ?? null})`;
	return {
		ok: true as const,
		id
	};
}
async function listVehicles(actorId: any, companyId: any) {
	const access = await requireStaff(actorId, "fleet");
	if (access.profile?.role === "company_admin" && access.profile.companyId !== companyId) throw new Error("You cannot view another company.");
	return (await (await getSql())`select * from vehicles where company_id = ${companyId} order by plate`).map((r) => ({
		id: String(r.id),
		plate: String(r.plate),
		category: String(r.category ?? ""),
		vehicleType: r.vehicle_type ? String(r.vehicle_type) : null,
		make: r.make ? String(r.make) : null,
		model: r.model ? String(r.model) : null,
		colour: r.colour ? String(r.colour) : null,
		axles: r.axles == null ? null : Number(r.axles),
		grossKg: r.gross_kg == null ? null : Number(r.gross_kg),
		lengthM: r.length_m == null ? null : Number(r.length_m)
	}));
}
async function recentPayments(actorId: any, environment: any) {
	await requireStaff(actorId, "payments");
	return (await (await getSql())`select o.reference, p.method, p.amount, p.status, p.created_at, p.provider_ref
    from payments p join orders o on o.id = p.order_id
    where p.environment = ${environment} order by p.created_at desc limit 15`).map((r) => ({
		reference: String(r.reference),
		method: String(r.method),
		amount: num(r.amount),
		status: String(r.status),
		at: iso(r.created_at),
		providerRef: r.provider_ref == null ? null : String(r.provider_ref)
	}));
}
function devToolsEnabled() {
	return process.env.PAD_DEV_TOOLS === "1" && process.env.NODE_ENV !== "production";
}
async function seedSynthetic(actorId: any) {
	await requireStaff(actorId, "payments");
	if (!devToolsEnabled()) return { ok: false as const, error: "Developer tools are disabled on this server (PAD_DEV_TOOLS is not set)." };
	if ((await activeMode(await getSql())) !== "simulation") return { ok: false as const, error: "Synthetic activity can only be created in simulated mode." };
	const names = [
		"Amina Ngo",
		"Paul Kamga",
		"Eric Mboua",
		"Sarah Nguetchou"
	];
	const results = [];
	for (let i = 0; i < 4; i += 1) results.push(await runPurchase({
		tariffItemId: i % 2 === 0 ? "ti_moto" : "ti_park_empty",
		band: i % 2 === 0 ? void 0 : "0_12",
		accessDate: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
		holderName: names[i],
		phone: `67000010${i}`,
		idType: "none",
		method: i % 2 === 0 ? "mtn" : "orange",
		idempotencyKey: `synthetic-${Date.now()}-${i}`,
		simulationOutcome: "success",
		channel: "online",
		vehiclePlate: i % 2 === 0 ? void 0 : `LT${100 + i}CM`
	}, actorId));
	return {
		ok: true as const,
		created: results.filter((r) => r.ok).length
	};
}

//#region Smobilpay provider (sandbox = "api_test", live = "live")
type PayMode = "simulation" | "api_test" | "live";
const MODES: PayMode[] = ["simulation", "api_test", "live"];
const PROVIDER_ENVS = ["api_test", "live"] as const;
/** Smobilpay guidance: do not poll verifytx for one payment more often than every 10 seconds. */
const VERIFY_GAP_MS = 10_000;
/** After this, a still-PENDING payment is shown as timed out; it is still re-checked so a late success issues the ticket. */
const PENDING_TIMEOUT_MS = 10 * 60_000;
/** Stop automatic re-checks after a day; staff can still reconcile by hand. */
const RECHECK_WINDOW_MS = 24 * 3600_000;
const LIVE_CONFIRM_PHRASE = "GO LIVE";

function envVar(name: string): string | undefined {
	const v = process.env[name]?.trim();
	return v ? v : undefined;
}
async function activeMode(sql: any): Promise<PayMode> {
	const env = String((await setting(sql, "payment.active_env")).env ?? "simulation");
	return (MODES as string[]).includes(env) ? env as PayMode : "simulation";
}
function providerBaseUrl(env: "api_test" | "live") {
	return env === "live"
		? envVar("SMOBILPAY_LIVE_URL") ?? "https://s3pv2cm.smobilpay.com/v2"
		: envVar("SMOBILPAY_SANDBOX_URL") ?? "https://s3p.smobilpay.staging.maviance.info/v2";
}
function serviceIdFor(method: string) {
	return method === "orange" ? envVar("SMOBILPAY_ORANGE_SERVICE_ID") ?? "30053" : envVar("SMOBILPAY_MTN_SERVICE_ID") ?? "20053";
}
function fingerprint(token: string, secret: string) {
	return createHash("sha256").update(`${token}\n${secret}`).digest("hex").slice(0, 16);
}
/** Credentials: admin-entered (encrypted in the database) win over environment variables. */
async function providerCredentials(sql: any, env: "api_test" | "live") {
	const row = (await sql`select * from payment_secrets where environment = ${env}`)[0];
	if (row?.secret_cipher) {
		const [token, secret] = openSecret(String(row.secret_cipher)).split("\n");
		if (token && secret) return { token, secret, source: "admin" as const, row };
	}
	const token = env === "live" ? envVar("SMOBILPAY_PUBLIC_TOKEN") : envVar("SMOBILPAY_SANDBOX_PUBLIC_TOKEN");
	const secret = env === "live" ? envVar("SMOBILPAY_SECRET_KEY") : envVar("SMOBILPAY_SANDBOX_SECRET_KEY");
	if (token && secret) return { token, secret, source: "environment" as const, row: row ?? null };
	return { token: "", secret: "", source: "none" as const, row: row ?? null };
}
async function providerClient(sql: any, env: "api_test" | "live") {
	const c = await providerCredentials(sql, env);
	if (c.source === "none") throw new SmobilpayError(`No Smobilpay ${env === "live" ? "live" : "sandbox"} keys are configured.`, "http");
	return new SmobilpayClient(providerBaseUrl(env), { token: c.token, secret: c.secret }, { timeoutMs: num(envVar("SMOBILPAY_TIMEOUT_MS") ?? 20000) });
}
var payItemCache = globalThis as any;
async function payItemFor(client: SmobilpayClient, env: string, method: string) {
	const override = method === "orange" ? envVar("SMOBILPAY_ORANGE_PAYITEM_ID") : envVar("SMOBILPAY_MTN_PAYITEM_ID");
	if (override) return override;
	const cache: Map<string, { id: string; t: number }> = payItemCache.__padPayItems ??= new Map();
	const key = `${env}:${client.baseUrl}:${method}`;
	const hit = cache.get(key);
	if (hit && Date.now() - hit.t < 3600_000) return hit.id;
	const rows = await client.cashout(serviceIdFor(method));
	if (!rows[0]?.payItemId) throw new SmobilpayError(`Smobilpay returned no cash-out item for service ${serviceIdFor(method)}.`, "invalid_response");
	cache.set(key, { id: rows[0].payItemId, t: Date.now() });
	return rows[0].payItemId;
}
async function paymentEvent(sql: any, paymentId: string, kind: string, detail: any = {}) {
	await sql`insert into payment_events (payment_id, kind, detail) values (${paymentId}, ${kind}, ${JSON.stringify(detail)}::jsonb)`;
}
function providerFailure(err: unknown) {
	if (err instanceof SmobilpayError) return { reason: err.respCode ? `provider_${err.respCode}` : `provider_${err.kind}`, detail: { kind: err.kind, http: err.httpStatus, respCode: err.respCode, message: err.message.slice(0, 200) } };
	return { reason: "provider_error", detail: { message: String((err as Error)?.message ?? err).slice(0, 200) } };
}

/** Start a real Smobilpay collection. The ticket is NOT issued here: only a server-side verifytx SUCCESS issues it. */
async function startProviderPayment(sql: any, p: any) {
	const { input, actor, row, quote, days, idH, idLast, idFull, plate, photoId, orderId, orderRef, paymentId, snapshot } = p;
	const env = p.env as "api_test" | "live";
	await sql`insert into orders (
    id, reference, idempotency_key, environment, channel, tariff_item_id, tariff_version, tariff_snapshot,
    band, extra_periods, amount, tax, total, holder_name, phone, payer_phone, id_type, id_hmac, id_last4, id_number, term_days,
    company_name, employee_ref, vehicle_plate, photo_id, access_date, user_id, counter_agent_id, status
  ) values (
    ${orderId}, ${orderRef}, ${input.idempotencyKey}, ${env}, ${input.channel}, ${String(row.id)}, ${num(row.version)},
    ${JSON.stringify(snapshot)}::jsonb, ${input.band ?? null}, ${input.extraPeriods ?? 0}, ${quote.base + quote.extra},
    ${quote.tax}, ${quote.total}, ${input.holderName}, ${input.phone}, ${input.payerPhone || input.phone},
    ${input.idType}, ${idH}, ${idLast}, ${idFull}, ${days}, ${input.companyName || null}, ${input.employeeRef || null}, ${plate},
    ${photoId}, ${input.accessDate}, ${actor}, ${input.channel === "counter" ? actor : null}, 'pending'
  )`;
	await saveVehicleDetails(sql, orderId, input);
	if (input.bulkId) await sql`update orders set bulk_id = ${String(input.bulkId)}, quantity = 1 where id = ${orderId}`;
	// trid = our payment id: unique, lets us find the payment at Smobilpay even if the collect response is lost.
	await sql`insert into payments (id, order_id, environment, method, amount, status, provider, trid)
    values (${paymentId}, ${orderId}, ${env}, ${input.method}, ${quote.total}, 'initiated', 'smobilpay', ${paymentId})`;
	await paymentEvent(sql, paymentId, "initiated", { environment: env, provider: "smobilpay" });
	await audit(sql, actor, "payment.initiated", orderRef, "initiated", { environment: env, provider: "smobilpay", total: quote.total });
	const fail = async (status: string, reason: string, detail: any) => {
		await sql`update payments set status = ${status}, reason = ${reason}, updated_at = now() where id = ${paymentId}`;
		await sql`update orders set status = ${status} where id = ${orderId}`;
		await paymentEvent(sql, paymentId, "failed", { reason, ...detail });
		await audit(sql, null, "payment.failed", orderRef, status, { reason });
	};
	let client: SmobilpayClient;
	let q;
	try {
		client = await providerClient(sql, env);
		const payItemId = await payItemFor(client, env, input.method);
		q = await client.quote(payItemId, quote.total);
		if (Math.round(q.amountLocalCur) !== Math.round(quote.total)) {
			await fail("failed", "quote_amount_mismatch", { quoted: q.amountLocalCur, expected: quote.total });
			return loadOrderResult(sql, orderId);
		}
		await sql`update payments set pay_item_id = ${payItemId}, quote_id = ${q.quoteId}, quote_price = ${Math.round(q.priceLocalCur)}, updated_at = now() where id = ${paymentId}`;
		await paymentEvent(sql, paymentId, "quoted", { quoteId: q.quoteId, price: q.priceLocalCur });
	} catch (err) {
		const f = providerFailure(err);
		await fail("failed", "provider_unavailable", f.detail);
		return loadOrderResult(sql, orderId);
	}
	// Idempotency guard: only one collect per payment, ever.
	const claimed = await sql`update payments set collect_started_at = now(), status = 'pending', updated_at = now()
    where id = ${paymentId} and collect_started_at is null returning id`;
	if (!claimed.length) return loadOrderResult(sql, orderId);
	const wallet = cmPhone(input.payerPhone || input.phone);
	try {
		const c = await client.collect({
			quoteId: q.quoteId,
			customerPhonenumber: wallet.intl,
			customerEmailaddress: envVar("SMOBILPAY_CUSTOMER_EMAIL") ?? "payments@pad-smart-access.cm",
			customerName: String(input.holderName).slice(0, 80),
			serviceNumber: wallet.local,
			trid: paymentId,
			tag: orderRef,
			callbackUrl: envVar("PAD_PUBLIC_URL") ? `${envVar("PAD_PUBLIC_URL")!.replace(/\/$/, "")}/api/payments/smobilpay/callback` : undefined,
		});
		await sql`update payments set ptn = ${c.ptn}, provider_ref = ${c.ptn}, provider_status = ${c.status}, reason = 'awaiting_customer_confirmation', updated_at = now() where id = ${paymentId}`;
		await paymentEvent(sql, paymentId, "collect_sent", { ptn: c.ptn, status: c.status });
	} catch (err) {
		const f = providerFailure(err);
		if (err instanceof SmobilpayError && err.kind === "http") {
			// Smobilpay refused the collection outright: no money can have moved.
			await fail("failed", f.reason, f.detail);
			return loadOrderResult(sql, orderId);
		}
		// Timeout / network: the result is unknown. Never collect again; verify by trid instead.
		await sql`update payments set reason = 'collect_unconfirmed', updated_at = now() where id = ${paymentId}`;
		await paymentEvent(sql, paymentId, "collect_unconfirmed", f.detail);
	}
	await sql`insert into notifications (channel, destination, template, body, status, environment) values (
    'in_app', ${input.phone}, 'payment_pending', ${`Approve the ${fcfa(quote.total)} payment for order ${orderRef} on your phone.`}, 'recorded', ${env}
  )`;
	return loadOrderResult(sql, orderId);
}

/** Ask Smobilpay for the real status (server-side) and apply it. Safe to call many times. */
async function refreshPayment(sql: any, payment: any, opts: { minGapMs?: number; includeSettled?: boolean } = {}) {
	if (String(payment.provider) !== "smobilpay") return payment;
	const status = String(payment.status);
	const open = ["initiated", "pending", "timeout"].includes(status);
	// Settled payments are re-checked only by staff reconciliation, to catch operator reversals.
	if (!open && !(opts.includeSettled && status === "succeeded")) return payment;
	const created = new Date(iso(payment.created_at)).getTime();
	if (Date.now() - created > RECHECK_WINDOW_MS) return payment;
	const gap = opts.minGapMs ?? VERIFY_GAP_MS;
	const touched = await sql`update payments set last_checked_at = now(), checks = checks + 1
    where id = ${String(payment.id)} and (last_checked_at is null or last_checked_at < now() - (${gap} * interval '1 millisecond')) returning id`;
	if (!touched.length) return payment;
	const env = String(payment.environment) as "api_test" | "live";
	let tx;
	try {
		const client = await providerClient(sql, env);
		tx = await client.verify(payment.ptn ? { ptn: String(payment.ptn) } : { trid: String(payment.trid) });
	} catch (err) {
		await paymentEvent(sql, String(payment.id), "verify_error", providerFailure(err).detail);
		return payment;
	}
	const pid = String(payment.id);
	const oid = String(payment.order_id);
	const order = (await sql`select reference from orders where id = ${oid}`)[0];
	if (!tx) {
		if (!payment.ptn && Date.now() - created > 5 * 60_000) {
			await sql`update payments set status = 'failed', reason = 'not_received_by_provider', updated_at = now() where id = ${pid} and status in ('initiated','pending','timeout')`;
			await sql`update orders set status = 'failed' where id = ${oid}`;
			await paymentEvent(sql, pid, "not_found_at_provider", {});
		}
		return (await sql`select * from payments where id = ${pid}`)[0];
	}
	if (tx.trid && tx.trid !== String(payment.trid)) {
		await paymentEvent(sql, pid, "verify_mismatch", { trid: tx.trid });
		return payment;
	}
	await sql`update payments set provider_status = ${tx.status}, error_code = ${tx.errorCode ?? null}, ptn = coalesce(ptn, ${tx.ptn}), provider_ref = coalesce(provider_ref, ${tx.ptn}) where id = ${pid}`;
	if (tx.status === "SUCCESS") {
		const expected = payment.quote_price == null ? num(payment.amount) : num(payment.quote_price);
		if (tx.priceLocalCur != null && Math.round(tx.priceLocalCur) !== Math.round(expected)) {
			const r = await sql`update payments set status = 'amount_mismatch', reason = 'amount_mismatch', provider_amount = ${Math.round(tx.priceLocalCur)}, updated_at = now() where id = ${pid} and status in ('initiated','pending','timeout') returning id`;
			if (r.length) {
				await sql`update orders set status = 'amount_mismatch' where id = ${oid}`;
				await paymentEvent(sql, pid, "amount_mismatch", { paid: tx.priceLocalCur, expected });
				await audit(sql, null, "payment.amount_mismatch", String(order?.reference), "held", { paid: tx.priceLocalCur, expected });
			}
		} else {
			// Atomic transition: exactly one caller issues the ticket.
			const r = await sql`update payments set status = 'succeeded', reason = null, provider_amount = ${tx.priceLocalCur == null ? null : Math.round(tx.priceLocalCur)}, updated_at = now() where id = ${pid} and status in ('initiated','pending','timeout') returning id`;
			if (r.length) {
				await sql`update orders set status = 'paid' where id = ${oid}`;
				await paymentEvent(sql, pid, "confirmed", { ptn: tx.ptn });
				await audit(sql, null, "payment.confirmed", String(order?.reference), "succeeded", { ptn: tx.ptn, environment: env });
				await issueTicket(sql, oid, pid, false);
			}
		}
	} else if (tx.status === "ERRORED" && open) {
		const d = describeErrorCode(tx.errorCode);
		const r = await sql`update payments set status = ${d.status}, reason = ${d.reason}, updated_at = now() where id = ${pid} and status in ('initiated','pending','timeout') returning id`;
		if (!r.length) return (await sql`select * from payments where id = ${pid}`)[0];
		await sql`update orders set status = ${d.status} where id = ${oid}`;
		await paymentEvent(sql, pid, "errored", { errorCode: tx.errorCode, reason: d.reason });
		await audit(sql, null, "payment.failed", String(order?.reference), d.status, { reason: d.reason, errorCode: tx.errorCode });
	} else if (tx.status === "REVERSED") {
		if (status !== "reversed") await markReversed(sql, pid, oid, String(order?.reference));
	} else if (open && Date.now() - created > PENDING_TIMEOUT_MS && status !== "timeout") {
		await sql`update payments set status = 'timeout', reason = 'awaiting_customer_confirmation', updated_at = now() where id = ${pid} and status in ('initiated','pending')`;
		await paymentEvent(sql, pid, "timeout_shown", {});
	}
	return (await sql`select * from payments where id = ${pid}`)[0];
}
async function markReversed(sql: any, pid: string, oid: string, ref: string) {
	await sql`update payments set status = 'reversed', reason = 'provider_reversed', updated_at = now() where id = ${pid}`;
	await sql`update orders set status = 'reversed' where id = ${oid}`;
	await sql`update tickets set status = 'reversed', watermark = 'REVERSED' where order_id = ${oid}`;
	await paymentEvent(sql, pid, "reversed", {});
	await audit(sql, null, "payment.reversed", ref, "reversed", {});
}

/** Public: the buyer's page polls this. It only READS the verified result; it cannot set it. */
async function paymentStatus(orderReference: string, phone: string) {
	if (lookupLimited("paystatus", phone, 120, 600)) return { ok: false as const, error: "Too many checks. Wait a moment." };
	const sql = await getSql();
	const order = (await sql`select * from orders where reference = ${orderReference.trim()}`)[0];
	if (!order || phoneKey(order.phone) !== phoneKey(phone)) return { ok: false as const, error: "No order matches that reference and telephone number." };
	const payment = (await sql`select * from payments where order_id = ${String(order.id)} order by created_at desc limit 1`)[0];
	if (payment) await refreshPayment(sql, payment);
	return loadOrderResult(sql, String(order.id));
}

/** Webhook from Smobilpay. The body is never trusted: it only triggers a server-side verifytx. */
async function smobilpayCallback(headers: Headers, rawBody: string) {
	if (limited(`callback-ip:${clientIp()}`, 120, 6e4)) return { ok: false };
	let body: any = {};
	try { body = JSON.parse(rawBody || "{}"); } catch { /* ignore */ }
	const ptn = String(headers.get("x-ptn") ?? body.ptn ?? "").slice(0, 64);
	const trid = String(body.trid ?? "").slice(0, 64);
	if (!ptn && !trid) return { ok: true };
	const sql = await getSql();
	const payment = (await sql`select * from payments where provider = 'smobilpay' and ((${ptn} <> '' and ptn = ${ptn}) or (${trid} <> '' and trid = ${trid})) limit 1`)[0];
	if (payment) {
		await paymentEvent(sql, String(payment.id), "callback_received", { ptn: ptn || null, status: String(body.status ?? "").slice(0, 16) });
		await refreshPayment(sql, payment, { minGapMs: 2000 });
	}
	return { ok: true };
}

/** Staff: re-check every open provider payment (respecting the 10 s gap per payment). */
async function reconcilePayments(actorId: any) {
	await requireStaff(actorId, "payments");
	const sql = await getSql();
	const open = await sql`select * from payments where provider = 'smobilpay' and status in ('initiated','pending','timeout','succeeded') and created_at > now() - interval '24 hours' order by created_at limit 100`;
	let changed = 0;
	for (const p of open) {
		const after = await refreshPayment(sql, p, { includeSettled: true });
		if (String(after?.status) !== String(p.status)) changed += 1;
	}
	await audit(sql, actorId, "payment.reconcile", "smobilpay", "ok", { checked: open.length, changed });
	return { ok: true as const, checked: open.length, changed };
}

function isOwner(role: string | undefined) {
	return role === "super_admin";
}
function dataKeyConfigured() {
	return (envVar("PAD_DATA_KEY")?.length ?? 0) >= 16;
}
async function paymentSettings(actorId: any) {
	const access = await requireStaff(actorId, "payments");
	const sql = await getSql();
	const mode = await activeMode(sql);
	const envs = [];
	for (const env of PROVIDER_ENVS) {
		const c = await providerCredentials(sql, env);
		const row = c.row;
		const fp = c.source === "none" ? null : fingerprint(c.token, c.secret);
		const testOk = Boolean(row?.last_test_ok) && row?.last_test_fingerprint === fp && row?.last_test_at && Date.now() - new Date(iso(row.last_test_at)).getTime() < RECHECK_WINDOW_MS;
		envs.push({
			environment: env,
			label: env === "live" ? "Live" : "Sandbox",
			baseUrl: providerBaseUrl(env),
			source: c.source,
			tokenMasked: c.source === "none" ? null : mask(c.token),
			secretMasked: c.source === "none" ? null : "•".repeat(12),
			updatedAt: row?.updated_at ? iso(row.updated_at) : null,
			lastTest: row?.last_test_at ? { ok: Boolean(row.last_test_ok), at: iso(row.last_test_at), detail: row.last_test_detail == null ? "" : String(row.last_test_detail), currentKeys: row.last_test_fingerprint === fp } : null,
			testPassing: testOk,
		});
	}
	const live = envs.find((e) => e.environment === "live")!;
	const counts = await sql`select environment, status, count(*)::int as n from payments group by environment, status`;
	return {
		mode,
		role: access.profile?.role ?? "",
		canSwitchLive: isOwner(access.profile?.role),
		dataKeyConfigured: dataKeyConfigured(),
		signingKeyConfigured: (envVar("PAD_SIGNING_KEY")?.length ?? 0) >= 16,
		serviceIds: { mtn: serviceIdFor("mtn"), orange: serviceIdFor("orange") },
		callbackUrl: envVar("PAD_PUBLIC_URL") ? `${envVar("PAD_PUBLIC_URL")!.replace(/\/$/, "")}/api/payments/smobilpay/callback` : null,
		confirmPhrase: LIVE_CONFIRM_PHRASE,
		environments: envs,
		liveChecklist: [
			{ id: "owner", ok: isOwner(access.profile?.role), label: "You are the owner (super-administrator)" },
			{ id: "keys", ok: live.source !== "none", label: "Live API keys are stored" },
			{ id: "test", ok: live.testPassing, label: "Live connection test passed in the last 24 h with the current keys" },
			{ id: "data_key", ok: dataKeyConfigured(), label: "PAD_DATA_KEY is set on the server (keys are encrypted with it)" },
			{ id: "signing_key", ok: (envVar("PAD_SIGNING_KEY")?.length ?? 0) >= 16, label: "PAD_SIGNING_KEY is set on the server (card signatures)" },
		],
		counts: counts.map((c: any) => ({ environment: String(c.environment), status: String(c.status), n: num(c.n) })),
	};
}
async function saveSmobilpayKeys(actorId: any, input: { environment: "api_test" | "live"; token: string; secret: string; code: string }) {
	const access = await requireStaff(actorId, "payments");
	const sql = await getSql();
	if (!isOwner(access.profile?.role)) {
		await audit(sql, actorId, "payment.credentials_denied", input.environment, "denied", {});
		return { ok: false as const, error: "Only the owner (super-administrator) can enter or replace Smobilpay keys." };
	}
	if (process.env.NODE_ENV === "production" && !dataKeyConfigured()) return { ok: false as const, error: "Set PAD_DATA_KEY on the server before storing payment keys." };
	const token = input.token.trim();
	const secret = input.secret.trim();
	if (token.length < 8 || secret.length < 8 || /\s/.test(token + secret)) return { ok: false as const, error: "The public token or the secret key looks incomplete." };
	const mfa = await stepUp(actorId, input.code);
	if (!mfa.ok) return mfa;
	const fp = fingerprint(token, secret);
	await sql`insert into payment_secrets (environment, api_key_masked, secret_cipher, key_fingerprint, last_test_ok, last_test_at, last_test_detail, last_test_fingerprint)
    values (${input.environment}, ${mask(token)}, ${sealSecret(`${token}\n${secret}`)}, ${fp}, null, null, null, null)
    on conflict (environment) do update set api_key_masked = excluded.api_key_masked, secret_cipher = excluded.secret_cipher,
      key_fingerprint = excluded.key_fingerprint, last_test_ok = null, last_test_at = null, last_test_detail = null, last_test_fingerprint = null, updated_at = now()`;
	await audit(sql, actorId, "payment.credentials_saved", input.environment, "ok", { token: mask(token) });
	// Replacing live keys while live: the mode stays, but the next switch to live needs a new test.
	return { ok: true as const };
}
async function clearSmobilpayKeys(actorId: any, input: { environment: "api_test" | "live"; code: string }) {
	const access = await requireStaff(actorId, "payments");
	const sql = await getSql();
	if (!isOwner(access.profile?.role)) return { ok: false as const, error: "Only the owner (super-administrator) can remove Smobilpay keys." };
	if ((await activeMode(sql)) === input.environment) return { ok: false as const, error: "Switch to another payment mode before removing the keys it uses." };
	const mfa = await stepUp(actorId, input.code);
	if (!mfa.ok) return mfa;
	await sql`delete from payment_secrets where environment = ${input.environment}`;
	await audit(sql, actorId, "payment.credentials_removed", input.environment, "ok", {});
	return { ok: true as const };
}
async function testSmobilpay(actorId: any, environment: "api_test" | "live") {
	await requireStaff(actorId, "payments");
	const sql = await getSql();
	if (limited(`smp-test:${actorId}`, 10, 6e5)) return { ok: false as const, error: "Too many tests. Wait 10 minutes." };
	const c = await providerCredentials(sql, environment);
	if (c.source === "none") return { ok: false as const, error: "No keys are configured for this environment." };
	const fp = fingerprint(c.token, c.secret);
	const steps: { step: string; ok: boolean; detail: string }[] = [];
	let ok = false;
	try {
		const client = await providerClient(sql, environment);
		const ping = await client.ping();
		steps.push({ step: "ping", ok: true, detail: `API ${ping.version} answered (signature accepted)` });
		for (const m of ["mtn", "orange"]) {
			try {
				const rows = await client.cashout(serviceIdFor(m));
				steps.push({ step: `${m === "mtn" ? "MTN MoMo" : "Orange Money"} service ${serviceIdFor(m)}`, ok: rows.length > 0, detail: rows[0] ? `${rows[0].name || rows[0].merchant} · ${rows[0].payItemId}` : "no cash-out item" });
			} catch (err) {
				steps.push({ step: `${m === "mtn" ? "MTN MoMo" : "Orange Money"} service ${serviceIdFor(m)}`, ok: false, detail: providerFailure(err).detail.message ?? "error" });
			}
		}
		ok = steps.every((s) => s.ok);
	} catch (err) {
		const f = providerFailure(err);
		steps.push({ step: "ping", ok: false, detail: `${f.detail.message ?? f.reason}${(f.detail as any).respCode ? ` (code ${(f.detail as any).respCode})` : ""}` });
	}
	const detail = steps.map((s) => `${s.ok ? "OK" : "FAIL"} ${s.step}: ${s.detail}`).join(" | ").slice(0, 900);
	await sql`insert into payment_secrets (environment, last_test_ok, last_test_at, last_test_detail, last_test_fingerprint)
    values (${environment}, ${ok}, now(), ${detail}, ${fp})
    on conflict (environment) do update set last_test_ok = ${ok}, last_test_at = now(), last_test_detail = ${detail}, last_test_fingerprint = ${fp}`;
	await audit(sql, actorId, "payment.connection_test", environment, ok ? "passed" : "failed", { steps: steps.map((s) => `${s.step}:${s.ok}`) });
	return { ok: true as const, passed: ok, steps, baseUrl: providerBaseUrl(environment) };
}
async function setPaymentMode(actorId: any, input: { mode: PayMode; code: string; confirm?: string }) {
	const access = await requireStaff(actorId, "payments");
	const sql = await getSql();
	const from = await activeMode(sql);
	const deny = async (error: string) => {
		await audit(sql, actorId, "payment.mode_denied", `${from}->${input.mode}`, "denied", { error });
		return { ok: false as const, error };
	};
	if (input.mode === from) return { ok: true as const, mode: from };
	if (input.mode === "live" || from === "live") {
		if (!isOwner(access.profile?.role)) return deny("Only the owner (super-administrator) can turn live payments on or off.");
	}
	if (input.mode !== "simulation") {
		const s = await paymentSettings(actorId);
		const env = s.environments.find((e) => e.environment === input.mode)!;
		if (env.source === "none") return deny(`Store the ${env.label.toLowerCase()} keys first.`);
		if (!env.testPassing) return deny(`Run a passing ${env.label.toLowerCase()} connection test with the current keys first (valid 24 h).`);
		if (input.mode === "live") {
			if (String(input.confirm ?? "").trim().toUpperCase() !== LIVE_CONFIRM_PHRASE) return deny(`Type ${LIVE_CONFIRM_PHRASE} to confirm.`);
			if (!s.dataKeyConfigured) return deny("Set PAD_DATA_KEY on the server before going live.");
			if (!s.signingKeyConfigured && process.env.NODE_ENV === "production") return deny("Set PAD_SIGNING_KEY on the server before going live.");
		}
	}
	const mfa = await stepUp(actorId, input.code);
	if (!mfa.ok) return deny(mfa.error);
	await sql`insert into app_settings (key, value) values ('payment.active_env', ${JSON.stringify({ env: input.mode })}::jsonb)
    on conflict (key) do update set value = excluded.value, updated_at = now()`;
	await sql`update app_settings set value = ${JSON.stringify({ enabled: input.mode === "live" })}::jsonb, updated_at = now() where key = 'payment.live_enabled'`;
	await audit(sql, actorId, "payment.mode_changed", `${from}->${input.mode}`, "ok", { from, to: input.mode });
	return { ok: true as const, mode: input.mode };
}
//#endregion


function maskPhone(phone: any): string {
	const d = String(phone ?? "").replace(/\D/g, "");
	if (d.length < 4) return "····";
	return `····${d.slice(-4)}`;
}
function last9(phone: any): string {
	return String(phone ?? "").replace(/\D/g, "").slice(-9);
}
async function staffSearchByPhone(actorId: any, phone: any) {
	await requireStaff(actorId, "security");
	const digits = String(phone ?? "").replace(/\D/g, "");
	if (digits.length < 8) return { ok: false as const, error: "Enter a telephone number (at least 8 digits)." };
	if (limited(`staff-phone:${actorId}`, 40, 6e5) || limited(`staff-phone-ip:${clientIp()}`, 120, 6e5)) {
		return { ok: false as const, error: "Too many searches. Wait a few minutes." };
	}
	const sql = await getSql();
	const tail = digits.slice(-9);
	const rows = await sql`select t.id, t.reference, t.holder_name, t.phone, t.id_last4, t.status, t.expires_at,
      t.item_name_en, t.item_name_fr, t.vehicle_plate, t.photo_id, t.amount, t.method, t.watermark, t.category_slug,
      o.payer_phone
    from tickets t
    left join orders o on o.id = t.order_id
    where right(regexp_replace(t.phone, '[^0-9]', '', 'g'), 9) = ${tail}
       or right(regexp_replace(coalesce(o.phone, ''), '[^0-9]', '', 'g'), 9) = ${tail}
       or right(regexp_replace(coalesce(o.payer_phone, ''), '[^0-9]', '', 'g'), 9) = ${tail}
    order by t.created_at desc
    limit 20`;
	await audit(sql, actorId, "access.phone_search", tail.slice(-4), "ok", { matches: rows.length });
	return {
		ok: true as const,
		tickets: rows.map((r: any) => ({
			id: String(r.id),
			reference: String(r.reference),
			holderName: String(r.holder_name),
			phoneMasked: maskPhone(r.phone),
			payerMasked: r.payer_phone ? maskPhone(r.payer_phone) : null,
			idMasked: r.id_last4 ? `······${r.id_last4}` : null,
			status: String(r.status),
			expiresAt: iso(r.expires_at),
			itemEn: String(r.item_name_en),
			itemFr: String(r.item_name_fr),
			vehiclePlate: r.vehicle_plate ? String(r.vehicle_plate) : null,
			photoId: r.photo_id ? String(r.photo_id) : null,
			amount: num(r.amount),
			method: String(r.method ?? ""),
			watermark: r.watermark ? String(r.watermark) : null,
			categorySlug: String(r.category_slug ?? ""),
		})),
	};
}

async function getPublicAccount(userId: any) {
	if (!userId) return { user: null, account: null };
	const sql = await getSql();
	const users = await sql`select id, email, name from "user" where id = ${userId}`;
	const acc = (await sql`select * from public_accounts where user_id = ${userId}`)[0];
	let company = null;
	if (acc?.company_id) {
		const c = (await sql`select * from companies where id = ${String(acc.company_id)}`)[0];
		if (c) company = companyDto(c);
	}
	return {
		user: users[0] ? { id: String(users[0].id), email: String(users[0].email), name: String(users[0].name ?? "") } : { id: userId, email: null, name: "" },
		account: acc ? {
			kind: String(acc.kind),
			phone: acc.phone ? String(acc.phone) : null,
			status: String(acc.status),
			companyId: acc.company_id ? String(acc.company_id) : null,
			company,
			emailVerified: Boolean(acc.email_verified),
			phoneVerified: Boolean(acc.phone_verified),
		} : null,
	};
}

async function registerPublicAccount(userId: any, input: { kind: "individual" | "company"; phone?: string; companyName?: string }) {
	if (!userId) return { ok: false as const, error: "Sign in first." };
	if (limited(`acct:${userId}`, 8, 6e5) || limited(`acct-ip:${clientIp()}`, 20, 6e5)) {
		return { ok: false as const, error: "Too many attempts. Wait a few minutes." };
	}
	const sql = await getSql();
	const phone = input.phone ? String(input.phone).trim() : "";
	const digits = phone.replace(/\D/g, "");
	if (phone && digits.length < 8) return { ok: false as const, error: "Enter a valid telephone number." };
	if (digits.length >= 8) {
		const clash = await sql`select user_id from public_accounts where right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 9) = ${digits.slice(-9)} and user_id <> ${userId}`;
		if (clash[0]) return { ok: false as const, error: "This telephone number is already linked to an account." };
	}
	let companyId = null;
	let status = "active";
	if (input.kind === "company") {
		const name = String(input.companyName ?? "").trim();
		if (name.length < 2) return { ok: false as const, error: "Enter the company name." };
		companyId = `co_${randomBytes(5).toString("hex")}`;
		status = "pending";
		await sql`insert into companies (id, name, status, admin_user_id) values (${companyId}, ${name}, 'pending', ${userId})`;
		await audit(sql, userId, "company.registered", companyId, "pending", {});
	}
	await sql`insert into public_accounts (user_id, kind, phone, company_id, status)
    values (${userId}, ${input.kind}, ${phone || null}, ${companyId}, ${status})
    on conflict (user_id) do update set
      phone = coalesce(excluded.phone, public_accounts.phone),
      kind = excluded.kind,
      company_id = coalesce(excluded.company_id, public_accounts.company_id),
      status = case when public_accounts.kind = 'company' then public_accounts.status else excluded.status end`;
	// Attach existing guest tickets bought with this phone (same last 9 digits), no IDOR: only unmatched tickets.
	if (digits.length >= 9) {
		await sql`update orders set user_id = ${userId}
      where user_id is null and right(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = ${digits.slice(-9)}`;
	}
	await audit(sql, userId, "account.registered", input.kind, "ok", {});
	return { ok: true as const, ...(await getPublicAccount(userId)) };
}

async function resolveLoginEmail(identifier: string) {
	const raw = identifier.trim();
	if (raw.includes("@")) return raw.toLowerCase();
	const digits = raw.replace(/\D/g, "");
	if (digits.length < 8) return null;
	const sql = await getSql();
	const row = (await sql`select a.user_id, u.email from public_accounts a join "user" u on u.id = a.user_id
    where right(regexp_replace(coalesce(a.phone, ''), '[^0-9]', '', 'g'), 9) = ${digits.slice(-9)}`)[0];
	return row ? String(row.email) : null;
}

async function myTickets(userId: any) {
	if (!userId) return { ok: false as const, error: "Sign in first.", tickets: [] as any[] };
	const sql = await getSql();
	const acc = (await sql`select * from public_accounts where user_id = ${userId}`)[0];
	const phoneTail = acc?.phone ? last9(acc.phone) : "";
	const rows = await sql`select t.reference, t.holder_name, t.status, t.expires_at, t.starts_at, t.item_name_en, t.item_name_fr,
      t.amount, t.method, t.watermark, t.vehicle_plate, t.id_last4, t.category_slug, t.phone, o.user_id, o.company_name, o.id as order_id
    from tickets t
    join orders o on o.id = t.order_id
    where o.user_id = ${userId}
       or (${phoneTail} <> '' and right(regexp_replace(t.phone, '[^0-9]', '', 'g'), 9) = ${phoneTail} and o.user_id = ${userId})
    order by t.expires_at desc
    limit 80`;
	return {
		ok: true as const,
		tickets: rows.map((r: any) => ({
			reference: String(r.reference),
			holderName: String(r.holder_name),
			status: String(r.status),
			startsAt: iso(r.starts_at),
			expiresAt: iso(r.expires_at),
			itemEn: String(r.item_name_en),
			itemFr: String(r.item_name_fr),
			amount: num(r.amount),
			method: String(r.method ?? ""),
			watermark: r.watermark ? String(r.watermark) : null,
			vehiclePlate: r.vehicle_plate ? String(r.vehicle_plate) : null,
			idMasked: r.id_last4 ? `······${r.id_last4}` : null,
			categorySlug: String(r.category_slug ?? ""),
			phoneMasked: maskPhone(r.phone),
		})),
	};
}

async function claimTicket(userId: any, reference: any, phone: any) {
	if (!userId) return { ok: false as const, error: "Sign in first." };
	if (lookupLimited("claim", phone, 10, 40)) return { ok: false as const, error: "Too many attempts." };
	const got = await getTicket(reference, phone, true);
	if (!got.ok || !got.ticket) return { ok: false as const, error: got.error ?? "No ticket matches that reference and telephone number." };
	const sql = await getSql();
	const row = (await sql`select order_id from tickets where reference = ${String(got.ticket.reference)}`)[0];
	if (!row) return { ok: false as const, error: "Ticket not found." };
	const order = (await sql`select user_id from orders where id = ${String(row.order_id)}`)[0];
	if (order?.user_id && String(order.user_id) !== userId) return { ok: false as const, error: "This ticket already belongs to another account." };
	await sql`update orders set user_id = ${userId} where id = ${String(row.order_id)}`;
	await audit(sql, userId, "account.claim_ticket", String(got.ticket.reference), "ok", {});
	return { ok: true as const };
}

async function approveCompany(actorId: any, companyId: any, approve: any) {
	await requireStaff(actorId, "companies");
	const sql = await getSql();
	const next = approve ? "approved" : "rejected";
	await sql`update companies set status = ${next} where id = ${companyId}`;
	await sql`update public_accounts set status = ${approve ? "active" : "rejected"} where company_id = ${companyId}`;
	await audit(sql, actorId, approve ? "company.approved" : "company.rejected", companyId, next, {});
	return { ok: true as const, status: next };
}

async function runBulkPurchase(input: any, actor: any) {
	if (!actor) return { ok: false as const, error: "Sign in first." };
	const holders = Array.isArray(input.holders) ? input.holders : [];
	if (holders.length < 1 || holders.length > 50) return { ok: false as const, error: "Add between 1 and 50 people or vehicles." };
	const sql = await getSql();
	const acc = (await sql`select * from public_accounts where user_id = ${actor}`)[0];
	if (!acc || String(acc.kind) !== "company") return { ok: false as const, error: "Only a company account can buy in bulk." };
	const company = (await sql`select * from companies where id = ${String(acc.company_id)}`)[0];
	if (!company || String(company.status) !== "approved") {
		return { ok: false as const, error: "Staff must approve the company before bulk purchases or company tariffs." };
	}
	if (limited(`bulk:${actor}`, 6, 6e5) || limited(`bulk-ip:${clientIp()}`, 20, 6e5)) {
		return { ok: false as const, error: "Too many bulk purchases. Wait a few minutes." };
	}
	const results = [];
	const bulkId = `bulk_${randomBytes(6).toString("hex")}`;
	for (let i = 0; i < holders.length; i += 1) {
		const h = holders[i];
		const res = await runPurchase({
			...input,
			...h,
			companyName: String(company.name),
			idempotencyKey: `${input.idempotencyKey}:${i}`,
			channel: "online",
			bulkId,
		}, actor);
		results.push({ holderName: h.holderName, ok: res.ok, error: res.ok ? undefined : res.error, ticket: res.ticket ?? null, orderReference: res.orderReference, total: res.total, status: res.status });
		if (!res.ok && i === 0) return { ok: false as const, error: res.error, results, bulkId };
	}
	const issued = results.filter((r) => r.ticket).length;
	const total = results.reduce((s, r) => s + (r.total ?? 0), 0);
	await audit(sql, actor, "purchase.bulk", bulkId, "ok", { requested: holders.length, issued, total });
	return { ok: true as const, bulkId, issued, requested: holders.length, total, results, orderReference: results[0]?.orderReference, status: results[0]?.status, ticket: results[0]?.ticket ?? null };
}

async function companyOrders(userId: any) {
	if (!userId) return { ok: false as const, error: "Sign in first.", orders: [] as any[] };
	const sql = await getSql();
	const acc = (await sql`select * from public_accounts where user_id = ${userId}`)[0];
	if (!acc?.company_id) return { ok: false as const, error: "No company is linked to this account.", orders: [] };
	if (acc.kind === "company" && String((await sql`select status from companies where id = ${String(acc.company_id)}`)[0]?.status) !== "approved" && String(acc.status) !== "active") {
		// still allow viewing
	}
	const rows = await sql`select o.reference, o.total, o.status, o.created_at, o.bulk_id, p.method, p.provider_ref, p.status as payment_status,
      (select count(*)::int from tickets t where t.order_id = o.id) as tickets,
      (select count(*)::int from tickets t where t.order_id = o.id and t.status = 'used') as used,
      (select count(*)::int from tickets t where t.order_id = o.id and t.status = 'expired') as expired
    from orders o
    left join payments p on p.order_id = o.id
    where o.user_id = ${userId}
    order by o.created_at desc
    limit 80`;
	return {
		ok: true as const,
		orders: rows.map((r: any) => ({
			reference: String(r.reference),
			total: num(r.total),
			status: String(r.status),
			createdAt: iso(r.created_at),
			bulkId: r.bulk_id ? String(r.bulk_id) : null,
			method: r.method ? String(r.method) : null,
			paymentRef: r.provider_ref ? String(r.provider_ref) : null,
			paymentStatus: r.payment_status ? String(r.payment_status) : null,
			tickets: num(r.tickets),
			used: num(r.used),
			expired: num(r.expired),
		})),
	};
}

export {
	getCardSignature, cardSignatureImage, saveCardSignature, verifyPublic, paymentStatus, smobilpayCallback, reconcilePayments, paymentSettings, saveSmobilpayKeys, clearSmobilpayKeys, testSmobilpay, setPaymentMode, activeMode,
  addVehicle, assignStaff, authorize, claimSuper, confirmMfa, createCompany, dashboard, decideRefund, decideTariff,
  enroll, entryLog, getCatalog, getPublicConfig, getTicket, health, listApprovals, listAudit, listCheckpoints, saveCheckpoint, setCheckpointStatus,
  listCompanies, listIncidents, listParking, listPayments, listRefunds, listStaff, listSupport, listTickets,
  listVehicles, openSecret, paymentCenter, photoForTicket, previewQuote, proposeTariff, recentPayments, recover,
  reportIncident, requestRefund, revokeUserSessions, runPurchase, saveSimulation, sealSecret,
  seedSynthetic, setCheckpointMode, staffByUser, staffPhoto, stepUp, supervision, suspendPurchases,
  ticketPdf, ticketsByPhone, updateSupport, verifyTicket,
  staffSearchByPhone, getPublicAccount, registerPublicAccount, resolveLoginEmail, myTickets, claimTicket, approveCompany, runBulkPurchase, companyOrders, staffSetupNeeded,
};
//#endregion
