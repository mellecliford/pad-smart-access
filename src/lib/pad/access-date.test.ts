import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { doualaToday, isAccessDate, isAccessDateOnOrAfterToday, restoreDraftAccessDate } from "./access-date.ts";

describe("isAccessDate", () => {
  it("accepts a YYYY-MM-DD date and rejects empty or partial values", () => {
    assert.equal(isAccessDate("2026-12-15"), true);
    assert.equal(isAccessDate(""), false);
    assert.equal(isAccessDate("2026-12"), false);
    assert.equal(isAccessDate("today"), false);
    assert.equal(isAccessDate(undefined), false);
  });
});

describe("doualaToday and past dates", () => {
  it("uses the Africa/Douala civil date, not UTC", () => {
    // 4 Dec 2026 00:30 Douala is still 3 Dec 23:30 UTC
    assert.equal(doualaToday(Date.parse("2026-12-03T23:30:00.000Z")), "2026-12-04");
    assert.equal(doualaToday(Date.parse("2026-12-04T01:43:00+01:00")), "2026-12-04");
  });
  it("allows today and later dates, and rejects yesterday", () => {
    const today = "2026-12-04";
    assert.equal(isAccessDateOnOrAfterToday("2026-12-04", today), true);
    assert.equal(isAccessDateOnOrAfterToday("2026-12-20", today), true);
    assert.equal(isAccessDateOnOrAfterToday("2026-12-03", today), false);
    assert.equal(isAccessDateOnOrAfterToday("", today), false);
  });
});

describe("restoreDraftAccessDate", () => {
  const today = "2026-12-04";

  it("stays empty when the draft has no date", () => {
    assert.equal(restoreDraftAccessDate({}, today), "");
    assert.equal(restoreDraftAccessDate({ accessDate: "" }, today), "");
  });

  it("restores a date the user chose (accessDateChosen)", () => {
    assert.equal(restoreDraftAccessDate({ accessDate: today, accessDateChosen: true }, today), today);
    assert.equal(restoreDraftAccessDate({ accessDate: "2026-12-20", accessDateChosen: true }, today), "2026-12-20");
  });

  it("does not treat an old auto-filled today as a choice when the rest of the draft is empty", () => {
    assert.equal(restoreDraftAccessDate({ accessDate: today, idem: "idem-abc" }, today), "");
  });

  it("keeps a saved date on an old draft that already has typed fields", () => {
    assert.equal(restoreDraftAccessDate({ accessDate: today, holderName: "Amina Ngo" }, today), today);
    assert.equal(restoreDraftAccessDate({ accessDate: today, phone: "677111222" }, today), today);
  });

  it("keeps a date that is not today even if no other field was typed", () => {
    assert.equal(restoreDraftAccessDate({ accessDate: "2026-12-20" }, today), "2026-12-20");
  });

  it("does not restore a past access date, even if the user had chosen it", () => {
    assert.equal(restoreDraftAccessDate({ accessDate: "2026-12-03", accessDateChosen: true }, today), "");
    assert.equal(restoreDraftAccessDate({ accessDate: "2026-12-03", holderName: "Amina Ngo" }, today), "");
  });
});
