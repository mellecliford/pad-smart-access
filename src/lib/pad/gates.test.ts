import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { categorySlugs, isGateLive, listGates, normaliseGate, saveGate, setGateStatus, zonesFromRows } from "./gates.ts";
import { can } from "./domain.ts";

const CATS = ["personal", "vehicle", "parking", "company", "stevedore"];

describe("normaliseGate", () => {
  it("upper-cases the code and keeps categories in the official order", () => {
    const r = normaliseGate({ code: " a0 ", nameEn: "A0", kind: "gate", status: "operational", allowed: ["vehicle", "personal"] }, CATS);
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.value.code, "A0");
      assert.deepEqual(r.value.allowed, ["personal", "vehicle"]);
      assert.equal(r.value.nameFr, "A0", "French falls back to English");
    }
  });
  it("rejects an empty code, odd characters, unknown categories and a live gate with no category", () => {
    assert.equal(normaliseGate({ code: "", nameEn: "x", allowed: ["personal"] }, CATS).ok, false);
    assert.equal(normaliseGate({ code: "A<0>", nameEn: "x", allowed: ["personal"] }, CATS).ok, false);
    assert.equal(normaliseGate({ code: "A0", nameEn: "", allowed: ["personal"] }, CATS).ok, false);
    assert.equal(normaliseGate({ code: "A0", nameEn: "x", allowed: ["nope"] }, CATS).ok, false);
    assert.equal(normaliseGate({ code: "A0", nameEn: "x", status: "operational", allowed: [] }, CATS).ok, false);
    assert.equal(normaliseGate({ code: "A0", nameEn: "x", status: "inactive", allowed: [] }, CATS).ok, true);
  });
  it("keeps a written-in kind and status as typed (not 'Other')", () => {
    const r = normaliseGate({ code: "P1", nameEn: "Pier", kind: "Pier access", status: "Under works", allowed: ["stevedore"] }, CATS);
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.value.kind, "pier access");
      assert.equal(r.value.status, "under works");
      assert.equal(isGateLive(r.value.status), false, "only operational counts");
    }
  });
});

describe("permissions", () => {
  it("lets administrators and operations admins manage gates, supervisors only view", () => {
    assert.equal(can("super_admin", "gates"), true);
    assert.equal(can("system_admin", "gates"), true);
    assert.equal(can("operations_admin", "gates"), true);
    assert.equal(can("security_supervisor", "gates"), false);
    assert.equal(can("security_supervisor", "checkpoints"), true);
    assert.equal(can("security_agent", "gates"), false);
    assert.equal(can("counter_agent", "gates"), false);
  });
});

describe("managed gates in the database", () => {
  let sql: any;
  before(async () => {
    const pg = new PGlite();
    await pg.waitReady;
    const dir = new URL("../../../migrations/", import.meta.url);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) await pg.exec(readFileSync(new URL(f, dir), "utf8"));
    sql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
      let text = strings[0];
      for (let i = 0; i < values.length; i++) text += `$${i + 1}${strings[i + 1]}`;
      return (await pg.query(text, values as any[])).rows;
    };
  });

  it("seeds A0, A1, A2, A3 (Bonabéri) and B2, and keeps Gate 1 and Gate 4", async () => {
    const g = await listGates(sql);
    const by = Object.fromEntries(g.map((x) => [x.code, x]));
    for (const c of ["A0", "A1", "A2", "A3", "B2"]) assert.ok(by[c], `${c} is seeded`);
    assert.equal(by.A3.id, "cp_bonaberi", "Bonabéri keeps its record, so linked staff stay linked");
    assert.match(by.A3.nameEn, /Bonab/);
    assert.ok(by["GATE-1"] && by["GATE-4"], "Gate 1 and Gate 4 are not deleted");
    assert.deepEqual(by["GATE-1"].allowed, ["personal", "company", "stevedore"]);
    assert.equal(by["GATE-4"].status, "operational");
    assert.equal(g.some((x) => /dock/i.test(x.nameEn + x.code)), false, "the dockers gate is not invented");
    assert.deepEqual(g.slice(0, 5).map((x) => x.code), ["A0", "A1", "A2", "A3", "B2"], "main gates come first, in order");
  });

  it("creates, edits and deactivates a gate without deleting it", async () => {
    const made = await saveGate(sql, { code: "d1", nameEn: "Dockers gate (test)", nameFr: "Porte dockers (test)", kind: "gate", status: "operational", allowed: ["stevedore"] });
    assert.ok(made.ok && made.created);
    const id = made.ok ? made.id : "";
    let g = (await listGates(sql)).find((x) => x.id === id)!;
    assert.equal(g.code, "D1");
    assert.deepEqual(g.allowed, ["stevedore"]);
    // appears in the card zones for stevedore only
    let z = zonesFromRows(await listGates(sql));
    assert.ok(z.en.stevedore.includes("Dockers gate (test)"));
    assert.ok(z.fr.stevedore.includes("Porte dockers (test)"));
    assert.equal((z.en.personal ?? []).includes("Dockers gate (test)"), false);
    // edit
    const ed = await saveGate(sql, { id, code: "D1", nameEn: "Dockers gate", nameFr: "Porte des dockers", kind: "checkpoint", status: "operational", allowed: ["stevedore", "company"] });
    assert.ok(ed.ok && !ed.created);
    g = (await listGates(sql)).find((x) => x.id === id)!;
    assert.equal(g.nameEn, "Dockers gate");
    assert.equal(g.kind, "checkpoint");
    assert.deepEqual(g.allowed, ["company", "stevedore"]);
    // deactivate: record stays, card list drops it
    const off = await setGateStatus(sql, id, "inactive");
    assert.ok(off.ok);
    g = (await listGates(sql)).find((x) => x.id === id)!;
    assert.equal(g.status, "inactive");
    z = zonesFromRows(await listGates(sql));
    assert.equal(z.en.stevedore.includes("Dockers gate"), false);
    // reactivate
    assert.ok((await setGateStatus(sql, id, "operational")).ok);
    z = zonesFromRows(await listGates(sql));
    assert.ok(z.en.stevedore.includes("Dockers gate"));
  });

  it("refuses a duplicate code and an unknown gate", async () => {
    const dup = await saveGate(sql, { code: "A0", nameEn: "Again", status: "operational", allowed: ["personal"] });
    assert.equal(dup.ok, false);
    const lower = await saveGate(sql, { code: "a1", nameEn: "Again", status: "operational", allowed: ["personal"] });
    assert.equal(lower.ok, false);
    const g = await listGates(sql);
    const a1 = g.find((x) => x.code === "A1")!;
    const clash = await saveGate(sql, { id: a1.id, code: "A0", nameEn: "A1", status: "operational", allowed: ["personal"] });
    assert.equal(clash.ok, false);
    assert.equal((await setGateStatus(sql, "cp_missing", "inactive")).ok, false);
  });

  it("deactivating Gate 4 does not move the staff linked to it, and reports them", async () => {
    await sql`insert into staff_profiles (user_id, role, full_name, checkpoint_id, active, mfa_confirmed) values ('u_gate4', 'security_agent', 'Agent Four', 'cp_gate4', true, true)`;
    const r = await setGateStatus(sql, "cp_gate4", "inactive");
    assert.ok(r.ok && r.staffAffected === 1);
    const row = (await sql`select checkpoint_id from staff_profiles where user_id = 'u_gate4'`)[0];
    assert.equal(row.checkpoint_id, "cp_gate4");
    const z = zonesFromRows(await listGates(sql));
    assert.equal((z.en.vehicle ?? []).includes("Gate 4"), false);
    assert.ok((z.en.vehicle ?? []).includes("A0"));
  });

  it("lists the access categories", async () => {
    assert.deepEqual((await categorySlugs(sql)).map((c) => c.slug), CATS);
  });
});
