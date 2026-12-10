import assert from "node:assert/strict";
import test from "node:test";
import {
  cardKind,
  formatMass,
  formatLength,
  vehicleDetailsSchema,
  evaluateIdentity,
  evaluatePlate,
  evaluateScan,
  parsePurchase,
  quotePrice,
  credentialPayload,
  referenceFromScan,
  ticketReference,
  validityWindow,
  type TariffItem,
} from "./domain.ts";
import { totpCode, verifyTotp, randomBase32 } from "./totp.ts";

const moto: TariffItem = {
  id: "ti_moto",
  pricing: "flat",
  amount_flat: 1500,
  band_0_12: null,
  band_12_24: null,
  band_24_48: null,
  extra_per_12h: null,
  tax_bps: 0,
  entry_mode: "single",
  validity_hours: 24,
};

const bus: TariffItem = {
  id: "ti_bus",
  pricing: "bands",
  amount_flat: null,
  band_0_12: 5000,
  band_12_24: 3000,
  band_24_48: 5100,
  extra_per_12h: null,
  tax_bps: 0,
  entry_mode: "entry_exit",
  validity_hours: null,
};

const park: TariffItem = {
  id: "ti_park_empty",
  pricing: "bands",
  amount_flat: null,
  band_0_12: 1000,
  band_12_24: 2000,
  band_24_48: 3000,
  extra_per_12h: 4000,
  tax_bps: 0,
  entry_mode: "parking",
  validity_hours: null,
};

test("motorcycle tariff is 1500 XAF", () => {
  const q = quotePrice(moto);
  assert.equal(q.total, 1500);
  assert.equal(q.tax, 0);
});

test("duration bands (bus, parking) are independent, not cumulative", () => {
  assert.equal(quotePrice(bus, "0_12").total, 5000);
  assert.equal(quotePrice(bus, "12_24").total, 3000);
  assert.equal(quotePrice(bus, "24_48").total, 5100);
});

test("parking extension is 4000 per 12h period", () => {
  assert.equal(quotePrice(park, "24_48", 2).total, 3000 + 8000);
});

test("client price is rejected by the purchase contract", () => {
  const parsed = parsePurchase({
    tariffItemId: "ti_moto",
    accessDate: "2026-11-25",
    holderName: "Amina Ngo",
    phone: "670000001",
    method: "mtn",
    idempotencyKey: "idem-123456",
    amount: 1,
    total: 1,
  });
  assert.equal("amount" in parsed, false);
  assert.equal("total" in parsed, false);
});

test("ticket references are non-sequential", () => {
  let i = 0;
  const seq = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
  const a = ticketReference(2026, () => seq[i++ % seq.length]);
  const b = ticketReference(2026, () => 0.99);
  assert.match(a, /^PAD-2026-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.notEqual(a, b);
});

test("a scan can read the reference from plain and signed QR payloads", () => {
  const payload = credentialPayload("PAD-2026-AB3D-EF4H");
  assert.equal(referenceFromScan(payload), "PAD-2026-AB3D-EF4H");
  // v2 cards carry a server signature: PAD2.<reference>.<signature>
  assert.equal(referenceFromScan("PAD2.PAD-2026-AB3D-EF4H.ABCDEFGHJK"), "PAD-2026-AB3D-EF4H");
  assert.equal(referenceFromScan("PAD3.PAD-2026-AB3D-EF4H.ABCDEFGHJK"), "PAD-2026-AB3D-EF4H");
  assert.equal(referenceFromScan("pad-2026-ab3d-ef4h"), "PAD-2026-AB3D-EF4H");
});

test("flat validity is the selected Douala civil day", () => {
  const { startsAt, expiresAt } = validityWindow({
    pricing: "flat",
    accessDate: "2026-11-25",
    issuedAt: new Date("2026-11-25T10:00:00Z"),
  });
  assert.equal(startsAt.toISOString(), "2026-11-24T23:00:00.000Z");
  assert.equal(expiresAt.toISOString(), "2026-11-25T22:59:59.000Z");
});

test("scan decisions", () => {
  const base = {
    environment: "operational" as const,
    status: "issued",
    expiresAt: "2026-11-26T22:59:59.000Z",
    usesRemaining: 1,
    entryMode: "single",
    paymentStatus: "succeeded",
    openEntry: false,
  };
  const ctx = {
    now: "2026-11-25T12:00:00.000Z",
    checkpointMode: "production" as const,
    checkpointKnown: true,
    checkpointAllows: true,
    networkOk: true,
  };
  assert.equal(evaluateScan(base, ctx).code, "eligible_entry");
  assert.equal(
    evaluateScan({ ...base, expiresAt: "2026-11-25T11:00:00.000Z" }, ctx).code,
    "expired",
  );
  assert.equal(evaluateScan({ ...base, status: "revoked" }, ctx).code, "revoked");
  assert.equal(evaluateScan({ ...base, usesRemaining: 0, status: "consumed" }, ctx).code, "eligible_entry");
  assert.equal(evaluateScan({ ...base, entryMode: "entry_exit", usesRemaining: 0, openEntry: false }, ctx).code, "already_consumed");
  assert.equal(evaluateScan(base, { ...ctx, checkpointAllows: false }).code, "unauthorized_checkpoint");
  assert.equal(evaluateScan(base, { ...ctx, checkpointMode: "production" }).code, "eligible_entry");
  assert.equal(
    evaluateScan({ ...base, environment: "simulation" }, { ...ctx, checkpointMode: "production" }).code,
    "eligible_entry",
  );
  assert.equal(
    evaluateScan({ ...base, environment: "api_test" }, { ...ctx, checkpointMode: "production" }).code,
    "test_ticket_in_production",
  );
  // Live mode: simulated, sandbox and legacy tickets no longer open the gate.
  assert.equal(evaluateScan({ ...base, environment: "simulation" }, { ...ctx, paymentMode: "live" }).code, "not_live_ticket");
  assert.equal(evaluateScan({ ...base, environment: "api_test" }, { ...ctx, paymentMode: "live" }).code, "not_live_ticket");
  assert.equal(evaluateScan({ ...base, environment: "operational" }, { ...ctx, paymentMode: "live" }).code, "not_live_ticket");
  assert.equal(evaluateScan({ ...base, environment: "live" }, { ...ctx, paymentMode: "live" }).code, "eligible_entry");
  // Sandbox mode: sandbox tickets can be tested at the gate.
  assert.equal(evaluateScan({ ...base, environment: "api_test" }, { ...ctx, paymentMode: "api_test" }).code, "eligible_entry");
  assert.equal(evaluateScan(base, { ...ctx, networkOk: false }).code, "network_unavailable");
  assert.equal(evaluateScan(null, ctx).code, "not_found");
});

test("identity and plate", () => {
  assert.equal(
    evaluateIdentity({ hasIdentity: true, idProvided: true, matches: true, inspected: true }).code,
    "identity_match",
  );
  assert.equal(
    evaluateIdentity({ hasIdentity: true, idProvided: true, matches: false, inspected: true }).code,
    "identity_mismatch",
  );
  assert.equal(
    evaluateIdentity({ hasIdentity: false, idProvided: false, matches: false, inspected: false }).code,
    "inspection_outstanding",
  );
  assert.equal(evaluatePlate({ expected: "LT 4527 CM", observed: "lt4527cm" }).code, "vehicle_match");
  assert.equal(evaluatePlate({ expected: "LT 4527 CM", observed: "CE 1" }).code, "vehicle_mismatch");
});

test("totp verifies the current code only", () => {
  const secret = randomBase32();
  const code = totpCode(secret, 1_700_000_000_000);
  assert.equal(verifyTotp(secret, code, 1_700_000_000_000), true);
  assert.equal(verifyTotp(secret, "000000", 1_700_000_000_000), false);
});

test("cardKind separates people, light vehicles and trucks", () => {
  assert.equal(cardKind({ categorySlug: "personal" }), "person");
  assert.equal(cardKind({ categorySlug: "vehicle", itemEn: "Vehicle up to 3.5 t (gross weight)" }), "vehicle");
  assert.equal(cardKind({ categorySlug: "vehicle", itemEn: "Vehicle over 3.5 t (gross weight)" }), "truck");
  assert.equal(cardKind({ categorySlug: "vehicle", vehicleType: "bus", vehicleGrossKg: 12000, itemEn: "Vehicle over 3.5 t" }), "vehicle");
  assert.equal(cardKind({ categorySlug: "parking" }), "truck");
  assert.equal(cardKind({ categorySlug: "personal", vehicleType: "tanker" }), "truck");
  assert.equal(cardKind({ categorySlug: "vehicle", vehicleType: "car", vehicleGrossKg: 1450 }), "vehicle");
});

test("metric formatting: kg below 3.5 t, tonnes above, metres for length", () => {
  assert.equal(formatMass(1450, "en"), "1\u202f450 kg");
  assert.equal(formatMass(1450, "fr"), "1\u202f450 kg");
  assert.equal(formatMass(26000, "en"), "26 t");
  assert.equal(formatMass(12500, "fr"), "12,5 t");
  assert.equal(formatLength(16.5, "fr"), "16,5 m");
  assert.equal(formatMass(null), "");
});

test("vehicle details are validated in metric units", () => {
  assert.equal(vehicleDetailsSchema.safeParse({ vehicleGrossKg: 44000, vehicleAxles: 5, vehicleLengthM: 16.5 }).success, true);
  assert.equal(vehicleDetailsSchema.safeParse({ vehicleGrossKg: 200000 }).success, false);
  assert.equal(vehicleDetailsSchema.safeParse({ vehicleAxles: 0 }).success, false);
  assert.equal(vehicleDetailsSchema.safeParse({ vehicleAxles: 14 }).success, true);
  assert.equal(vehicleDetailsSchema.safeParse({ vehicleType: "spaceship" }).success, true);
  assert.equal(vehicleDetailsSchema.safeParse({ vehicleType: "x".repeat(41) }).success, false);
});
