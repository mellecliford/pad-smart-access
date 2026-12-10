import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  authenticitySeal,
  formatSeal,
  plateCheck,
  signedPayload,
  signedPayloadV2,
  verifyTicketQr,
} from "./ticket-crypto.ts";

const key = "test-signing-key-at-least-16";
const ref = "PAD-2026-ABCD-EFGH";
const window = { startsAt: "2026-12-04T00:00:00.000+01:00", expiresAt: "2026-12-04T23:59:59.000+01:00" };
const otherWindow = { startsAt: "2026-12-05T00:00:00.000+01:00", expiresAt: "2026-12-05T23:59:59.000+01:00" };

describe("ticket QR signatures", () => {
  it("accepts a new PAD3 payload bound to the validity window", () => {
    const payload = signedPayload(key, ref, window);
    assert.match(payload, /^PAD3\.PAD-2026-ABCD-EFGH\.[A-Z0-9]{10}$/);
    assert.equal(verifyTicketQr(payload, key, window).signature, "valid");
    assert.equal(verifyTicketQr(payload, key, window).reference, ref);
  });

  it("rejects a PAD3 payload if the validity window is changed", () => {
    const payload = signedPayload(key, ref, window);
    assert.equal(verifyTicketQr(payload, key, otherWindow).signature, "invalid");
  });

  it("rejects a forged PAD3 signature", () => {
    const payload = `PAD3.${ref}.XXXXXXXXXX`;
    assert.equal(verifyTicketQr(payload, key, window).signature, "invalid");
  });

  it("still accepts the older PAD2 format (reference only)", () => {
    const payload = signedPayloadV2(key, ref);
    assert.match(payload, /^PAD2\.PAD-2026-ABCD-EFGH\.[A-Z0-9]{10}$/);
    assert.equal(verifyTicketQr(payload, key).signature, "valid");
    assert.equal(verifyTicketQr(payload, key, window).signature, "valid");
    assert.equal(verifyTicketQr(`PAD2.${ref}.XXXXXXXXXX`, key).signature, "invalid");
  });

  it("treats a plain reference as unsigned", () => {
    assert.equal(verifyTicketQr(ref, key, window).signature, "absent");
  });

  it("rejects a PAD3 payload if the plate is changed", () => {
    const withPlate = { ...window, plate: "LT123AB" };
    const payload = signedPayload(key, ref, withPlate);
    assert.equal(verifyTicketQr(payload, key, withPlate).signature, "valid");
    assert.equal(verifyTicketQr(payload, key, { ...withPlate, plate: "LT999ZZ" }).signature, "invalid");
    assert.equal(verifyTicketQr(payload, key, window).signature, "invalid");
  });

  it("prints a short authenticity seal that is not the secret key", () => {
    const seal = authenticitySeal(key, ref, window);
    assert.match(seal, /^[A-Z0-9]{8}$/);
    assert.notEqual(seal, key);
    assert.equal(formatSeal(seal), `${seal.slice(0, 4)}-${seal.slice(4)}`);
    assert.notEqual(authenticitySeal(key, ref, otherWindow), seal);
  });

  it("binds the plate check to the stored registration", () => {
    const a = plateCheck(key, ref, "LT 123 AB");
    const b = plateCheck(key, ref, "LT123AB");
    assert.equal(a, b);
    assert.match(a, /^[A-Z0-9]{4}$/);
    assert.notEqual(plateCheck(key, ref, "LT999ZZ"), a);
  });
});
