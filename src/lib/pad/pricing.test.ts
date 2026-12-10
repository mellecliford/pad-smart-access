import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  accessSpan,
  evaluateScan,
  parsePurchase,
  periodOffer,
  quotePrice,
  validityWindow,
  type TariffItem,
} from "./domain.ts";
import { starterCatalog } from "./starter-catalog.ts";

const periods = (id: string, day: number | null, week: number | null, month: number | null, entry = "period"): TariffItem => ({
  id, pricing: "periods", amount_flat: null, band_0_12: null, band_12_24: null, band_24_48: null, extra_per_12h: null,
  price_day: day, price_week: week, price_month: month, tax_bps: 0, entry_mode: entry, validity_hours: null,
});
const person = periods("ti_person", 1500, 8350, 23850, "single");
const light = periods("ti_veh_light", 3600, 12000, 18000);
const t2 = periods("ti_veh_heavy", 8350, 24000, 42000);
const t1 = periods("ti_veh_heavy_t1", 5963, 18000, 38000);
const moto: TariffItem = { id: "ti_moto", pricing: "flat", amount_flat: 1500, band_0_12: null, band_12_24: null, band_24_48: null, extra_per_12h: null, tax_bps: 0, entry_mode: "single", validity_hours: 24 };
const park: TariffItem = { id: "ti_park_empty", pricing: "bands", amount_flat: null, band_0_12: 1000, band_12_24: 2000, band_24_48: 3000, extra_per_12h: 4000, tax_bps: 0, entry_mode: "parking", validity_hours: null };

describe("official access prices (Tableau des tarifs d'accès)", () => {
  it("person: day 1500, week 8350, month 23850", () => {
    assert.equal(quotePrice(person, undefined, 0, "day").total, 1500);
    assert.equal(quotePrice(person, undefined, 0, "week").total, 8350);
    assert.equal(quotePrice(person, undefined, 0, "month").total, 23850);
  });
  it("vehicle up to 3.5 t: day 3600, week 12000, month 18000", () => {
    assert.equal(quotePrice(light, undefined, 0, "day").total, 3600);
    assert.equal(quotePrice(light, undefined, 0, "week").total, 12000);
    assert.equal(quotePrice(light, undefined, 0, "month").total, 18000);
  });
  it("vehicle over 3.5 t, tariff 2: day 8350, week 24000, month 42000", () => {
    assert.equal(quotePrice(t2, undefined, 0, "day").total, 8350);
    assert.equal(quotePrice(t2, undefined, 0, "week").total, 24000);
    assert.equal(quotePrice(t2, undefined, 0, "month").total, 42000);
  });
  it("vehicle over 3.5 t, tariff 1: day 5963, week 18000, month 38000", () => {
    assert.equal(quotePrice(t1, undefined, 0, "day").total, 5963);
    assert.equal(quotePrice(t1, undefined, 0, "week").total, 18000);
    assert.equal(quotePrice(t1, undefined, 0, "month").total, 38000);
    assert.equal(periodOffer(t1, "day").kind, "price");
    assert.equal(periodOffer(t1, "week").kind, "price");
    assert.equal(periodOffer(t1, "month").kind, "price");
  });
  it("a week or a month is never the daily price multiplied by 7 or 30", () => {
    for (const it of [person, light, t2, t1]) {
      assert.notEqual(quotePrice(it, undefined, 0, "week").total, quotePrice(it, undefined, 0, "day").total * 7);
      assert.notEqual(quotePrice(it, undefined, 0, "month").total, quotePrice(it, undefined, 0, "day").total * 30);
    }
    // an item with only a daily price does not get a computed week or month
    const dailyOnly = periods("x", 1000, null, null);
    assert.throws(() => quotePrice(dailyOnly, undefined, 0, "week"), /not confirmed/);
  });
  it("products without a stored weekly or monthly price are daily only and are not multiplied", () => {
    assert.equal(quotePrice(moto, undefined, 0, "day").total, 1500);
    assert.throws(() => quotePrice(moto, undefined, 0, "week"), /one day only/);
    assert.throws(() => quotePrice(moto, undefined, 0, "month"), /one day only/);
    assert.equal(periodOffer(moto, "week").kind, "unavailable");
    assert.throws(() => quotePrice(park, "12_24", 0, "week"), /one day only/);
    assert.equal(quotePrice(park, "24_48", 2).total, 3000 + 8000, "parking bands and extra periods are unchanged");
  });
  it("Custom is gone: the purchase contract only knows day, week and month", () => {
    const base = { tariffItemId: "ti_person", accessDate: "2026-12-10", holderName: "Amina Ngo", phone: "670000001", method: "mtn", idempotencyKey: "idem-123456" };
    assert.throws(() => parsePurchase({ ...base, term: "custom", termDays: 5 }));
    for (const term of ["day", "week", "month"]) assert.equal(parsePurchase({ ...base, term }).term, term);
    assert.equal("termDays" in parsePurchase({ ...base, termDays: 5 }), false);
    assert.equal(accessSpan("day"), 1);
    assert.equal(accessSpan("week"), 7);
    assert.equal(accessSpan("month"), 30);
  });
});

describe("validity of period passes", () => {
  const issued = new Date("2026-12-04T10:00:00Z");
  it("daily: the access day until midnight Africa/Douala", () => {
    const w = validityWindow({ pricing: "periods", accessDate: "2026-12-10", issuedAt: issued, days: accessSpan("day") });
    assert.equal(w.startsAt.toISOString(), "2026-12-09T23:00:00.000Z");
    assert.equal(w.expiresAt.toISOString(), "2026-12-10T22:59:59.000Z");
  });
  it("weekly: 7 days, until midnight at the end of the 7th day", () => {
    const w = validityWindow({ pricing: "periods", accessDate: "2026-12-10", issuedAt: issued, days: accessSpan("week") });
    assert.equal(w.startsAt.toISOString(), "2026-12-09T23:00:00.000Z");
    assert.equal(w.expiresAt.toISOString(), "2026-12-16T22:59:59.000Z");
  });
  it("monthly: 30 days, same end-of-day rule", () => {
    const w = validityWindow({ pricing: "periods", accessDate: "2026-12-10", issuedAt: issued, days: accessSpan("month") });
    assert.equal(w.expiresAt.toISOString(), "2027-01-08T22:59:59.000Z");
  });
});

describe("period passes are not consumed by an exit", () => {
  const ctx = { now: "2026-12-10T09:00:00.000Z", checkpointMode: "production" as const, checkpointKnown: true, checkpointAllows: true, networkOk: true };
  const ticket = (openEntry: boolean) => ({ environment: "operational" as const, status: "issued", expiresAt: "2026-12-16T22:59:59.000Z", usesRemaining: 1, entryMode: "period", openEntry, paymentStatus: "succeeded" as const });
  it("entry, then exit, then entry again are all allowed", () => {
    assert.equal(evaluateScan(ticket(false) as never, ctx).code, "eligible_entry");
    assert.equal(evaluateScan(ticket(true) as never, ctx).code, "eligible_exit");
    assert.equal(evaluateScan(ticket(false) as never, ctx).code, "eligible_entry");
  });
  it("still refused after the period ends", () => {
    assert.equal(evaluateScan(ticket(false) as never, { ...ctx, now: "2026-12-17T00:00:00.000Z" }).code, "expired");
  });
});

describe("stored prices (migrations 0011-0012 and the starter catalogue)", () => {
  let rows: Record<string, any>;
  before(async () => {
    const pg = new PGlite();
    await pg.waitReady;
    const dir = new URL("../../../migrations/", import.meta.url);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) await pg.exec(readFileSync(new URL(f, dir), "utf8"));
    rows = Object.fromEntries((await pg.query("select * from tariff_items")).rows.map((r: any) => [r.id, r]));
  });
  const stored = (id: string) => [rows[id].price_day, rows[id].price_week, rows[id].price_month];
  it("stores the confirmed prices", () => {
    assert.deepEqual(stored("ti_person"), [1500, 8350, 23850]);
    assert.deepEqual(stored("ti_veh_light"), [3600, 12000, 18000]);
    assert.deepEqual(stored("ti_veh_heavy"), [8350, 24000, 42000]);
    assert.deepEqual(stored("ti_veh_heavy_t1"), [5963, 18000, 38000]);
  });
  it("never stores 32 000, and invents no sub-labels", () => {
    const all = JSON.stringify(rows.ti_veh_heavy_t1);
    assert.equal(all.includes("32000"), false);
    for (const id of Object.keys(rows)) for (const v of [rows[id].price_day, rows[id].price_week, rows[id].price_month]) assert.ok(v != 32000, id);
    assert.match(rows.ti_veh_heavy_t1.name_en, /tariff 1/);
    assert.match(rows.ti_veh_heavy_t1.name_fr, /tarif 1/);
    assert.match(rows.ti_veh_heavy.name_en, /tariff 2/);
    assert.match(rows.ti_veh_heavy.name_fr, /tarif 2/);
    const names = `${rows.ti_veh_heavy_t1.name_en} ${rows.ti_veh_heavy_t1.name_fr} ${rows.ti_veh_heavy.name_en} ${rows.ti_veh_heavy.name_fr}`.toLowerCase();
    for (const word of ["loaded", "empty", "chargé", "vide", "plein"]) assert.equal(names.includes(word), false, word);
  });
  it("vehicle access is a period pass, not a single trip", () => {
    for (const id of ["ti_veh_light", "ti_veh_heavy", "ti_veh_heavy_t1"]) {
      assert.equal(rows[id].pricing, "periods");
      assert.equal(rows[id].entry_mode, "period");
      assert.equal(rows[id].band_0_12, null);
    }
  });
  it("leaves the other products as they were, with no invented weekly or monthly price", () => {
    for (const id of ["ti_moto", "ti_bus", "ti_park_empty", "ti_park_import", "ti_expert", "ti_forwarder", "ti_employee"]) {
      if (!rows[id]) continue;
      assert.equal(rows[id].price_week, null, id);
      assert.equal(rows[id].price_month, null, id);
    }
    assert.equal(rows.ti_moto.amount_flat, 1500);
    assert.deepEqual([rows.ti_bus.band_0_12, rows.ti_bus.band_12_24, rows.ti_bus.band_24_48], [5000, 3000, 5100]);
    assert.equal(rows.ti_park_empty.entry_mode, "parking");
  });
  it("the fresh-database starter catalogue matches the migration", () => {
    const by = Object.fromEntries(starterCatalog.items.map((i) => [i.id, i]));
    for (const id of ["ti_person", "ti_veh_light", "ti_veh_heavy", "ti_veh_heavy_t1"]) {
      assert.deepEqual([by[id].priceDay, by[id].priceWeek, by[id].priceMonth], stored(id), id);
      assert.equal(by[id].entryMode, rows[id].entry_mode, id);
    }
  });
});
