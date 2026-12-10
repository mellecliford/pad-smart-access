import test from "node:test";
import assert from "node:assert/strict";
import { entryTypeLabel, validityRule } from "./card-validity.ts";
import { validityWindow } from "./domain.ts";

const iso = (w: { startsAt: Date; expiresAt: Date }) => ({ startsAt: w.startsAt.toISOString(), expiresAt: w.expiresAt.toISOString() });

test("one calendar day: valid all day until midnight, English and French", () => {
  const w = iso(validityWindow({ pricing: "flat", accessDate: "2026-12-04", issuedAt: new Date("2026-12-04T05:00:00Z") }));
  const r = validityRule(w);
  assert.equal(r.kind, "day");
  assert.match(r.en, /Valid all day on 4 December 2026, until midnight \(Africa\/Douala\)/);
  assert.match(r.fr, /Valable toute la journée du 4 décembre 2026, jusqu'à minuit/);
  assert.equal(entryTypeLabel({ ...w, entryMode: "single" }, "en"), "Valid all day");
  assert.equal(entryTypeLabel({ ...w, entryMode: "single" }, "fr"), "Valable toute la journée");
});

test("multi-day flat pass: first day 00:00 to last day 23:59", () => {
  const w = iso(validityWindow({ pricing: "flat", accessDate: "2026-12-04", issuedAt: new Date("2026-12-04T05:00:00Z"), days: 7 }));
  const r = validityRule(w);
  assert.equal(r.kind, "days");
  assert.equal(r.days, 7);
  assert.match(r.en, /Valid for 7 days: from 4 December 2026 at 00:00 to 10 December 2026 at 23:59/);
  assert.match(r.fr, /Valable 7 jours : du 4 décembre 2026 à 00:00 au 10 décembre 2026 à 23:59/);
});

test("duration bands state the hours and the exact start and end", () => {
  const issuedAt = new Date("2026-12-04T05:40:00Z"); // 06:40 in Douala
  for (const [band, hours] of [["0_12", 12], ["12_24", 24], ["24_48", 48]] as const) {
    const w = iso(validityWindow({ pricing: "bands", accessDate: "2026-12-04", band, issuedAt }));
    const r = validityRule(w);
    assert.equal(r.kind, "hours");
    assert.equal(r.hours, hours);
    assert.match(r.en, new RegExp(`Valid for ${hours} hours: from 4 December 2026, 06:40 to`));
    assert.match(r.fr, new RegExp(`Valable ${hours} heures : du 4 décembre 2026, 06:40 au`));
  }
  const extra = iso(validityWindow({ pricing: "bands", accessDate: "2026-12-04", band: "24_48", extraPeriods: 2, issuedAt }));
  assert.equal(validityRule(extra).hours, 72);
  assert.match(validityRule(extra).en, /to 7 December 2026, 06:40|to 7 December 2026, 06:40 /);
});

test("bands keep their own entry label", () => {
  const w = iso(validityWindow({ pricing: "bands", accessDate: "2026-12-04", band: "0_12", issuedAt: new Date("2026-12-04T05:40:00Z") }));
  assert.equal(entryTypeLabel({ ...w, entryMode: "entry_exit" }, "en"), "One entry + exit");
  assert.equal(entryTypeLabel({ ...w, entryMode: "parking" }, "fr"), "Séjour parking");
});

test("period passes (daily, weekly, monthly vehicle access) are not single trips", () => {
  const w = { startsAt: "2026-12-04T00:00:00.000+01:00", expiresAt: "2026-12-10T23:59:59.000+01:00" };
  assert.equal(entryTypeLabel({ ...w, entryMode: "period" }, "en"), "Any number of entries and exits");
  assert.equal(entryTypeLabel({ ...w, entryMode: "period" }, "fr"), "Entrées et sorties illimitées");
});
