import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ticketStatus } from "./ticket-state.ts";

const now = Date.parse("2026-12-04T01:43:00+01:00");
const ticket = (over: Record<string, string> = {}) => ({
  startsAt: "2026-12-04T00:00:00.000+01:00",
  expiresAt: "2026-12-04T23:59:59.000+01:00",
  status: "issued",
  ...over,
});

describe("ticketStatus", () => {
  it("is Valid when now is inside the window", () => {
    const s = ticketStatus(ticket(), now);
    assert.equal(s.key, "valid");
    assert.equal(s.en, "VALID TICKET");
    assert.equal(s.fr, "TITRE VALIDE");
  });
  it("is Not yet valid when the start is still in the future", () => {
    const s = ticketStatus(ticket({ startsAt: "2026-12-20T00:00:00.000+01:00", expiresAt: "2026-12-20T23:59:59.000+01:00" }), now);
    assert.equal(s.key, "pending");
    assert.equal(s.en, "VALID FROM START DATE");
    assert.equal(s.fr, "VALABLE À PARTIR DU DÉBUT");
  });
  it("is Expired when expiresAt has passed", () => {
    const s = ticketStatus(ticket({ startsAt: "2026-12-03T00:00:00.000+01:00", expiresAt: "2026-12-03T23:59:59.000+01:00" }), now);
    assert.equal(s.key, "expired");
    assert.equal(s.en, "EXPIRED");
    assert.equal(s.fr, "EXPIRÉ");
  });
  it("keeps cancelled and test ahead of the date window", () => {
    assert.equal(ticketStatus(ticket({ status: "revoked" }), now).key, "cancelled");
    assert.equal(ticketStatus(ticket({ environment: "api_test", startsAt: "2026-12-20T00:00:00.000+01:00" }), now).key, "test");
  });
  it("treats a consumed calendar-day pass as valid until midnight, then expired", () => {
    assert.equal(ticketStatus(ticket({ status: "consumed", entryMode: "single" }), now).key, "valid");
    assert.equal(ticketStatus(ticket({
      status: "consumed",
      entryMode: "single",
      startsAt: "2026-12-03T00:00:00.000+01:00",
      expiresAt: "2026-12-03T23:59:59.000+01:00",
    }), now).key, "expired");
  });
  it("keeps parking or entry/exit consumed tickets as used while still in their window", () => {
    assert.equal(ticketStatus(ticket({ status: "consumed", entryMode: "parking" }), now).key, "used");
    assert.equal(ticketStatus(ticket({ status: "consumed", entryMode: "entry_exit" }), now).key, "used");
    assert.equal(ticketStatus(ticket({ status: "consumed" }), now).key, "used");
  });
});
