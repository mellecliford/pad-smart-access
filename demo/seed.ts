// Demo build only: first-run seed for the in-browser database.
import { getSql } from "./gen/db";
import * as store from "./gen/store";
import photoUrl from "./sample-photo.jpg?inline";

export const DEMO_USER_ID = "demo-owner";
let ready: Promise<void> | null = null;

const READY_TEXT = "LIVE DEMO · data stays on this phone · payments simulated · Find a ticket: 677123456 / code 5566 · Staff desks: /admin";
function banner(text = READY_TEXT) {
  if (typeof document === "undefined") return;
  const old = document.getElementById("pad-demo-ribbon");
  if (old) { old.textContent = text; return; }
  const b = document.createElement("div");
  b.id = "pad-demo-ribbon";
  b.setAttribute("role", "note");
  b.style.cssText = "position:fixed;left:0;right:0;top:0;z-index:9999;background:#f5b700;color:#0a2844;font:600 11px/1.3 system-ui,sans-serif;text-align:center;padding:3px 8px;pointer-events:none";
  b.textContent = text;
  document.body.appendChild(b);
  document.body.style.paddingTop = "18px";
}

async function seed() {
  const sql = await getSql();
  const done = await sql`select value from app_settings where key = 'demo.seeded'`;
  if (done.length) return;
  await sql`insert into "user" ("id", "name", "email", "emailVerified") values (${DEMO_USER_ID}, 'Port Owner (demo)', 'owner@demo.pad-smart-access', true) on conflict do nothing`;
  await sql`insert into staff_profiles (user_id, role, full_name, checkpoint_id, active, mfa_confirmed, step_up_until)
    values (${DEMO_USER_ID}, 'super_admin', 'Port Owner (demo)', 'cp_bonaberi', true, true, now() + interval '20 years')
    on conflict (user_id) do nothing`;
  const photoBase64 = String(photoUrl).slice(String(photoUrl).indexOf(",") + 1);
  const day = new Date().toISOString().slice(0, 10);
  const buy = (extra: Record<string, unknown>) => (store as any).runPurchase({
    accessDate: day, method: "mtn", idempotencyKey: "demo-" + Math.random(), term: "day", simulationOutcome: "success", channel: "online", ...extra,
  }, null).catch(() => null);
  await buy({ tariffItemId: "ti_person", holderName: "KAMGA Paul Armand", phone: "677123456", idType: "cni", idNumber: "112233445566", photoBase64, photoMime: "image/jpeg" });
  const veh = await sql`select t.id from tariff_items t join tariff_categories c on c.id = t.category_id where c.slug = 'vehicle' and t.status = 'active' order by t.id limit 1`.catch(() => [] as any[]);
  if (veh[0]) await buy({ tariffItemId: veh[0].id, holderName: "NGUETCHOU Samuel", phone: "699887766", idType: "cni", idNumber: "998877665544", vehiclePlate: "LT 4527 CM", companyName: "ETS Logistic SARL", method: "orange", photoBase64, photoMime: "image/jpeg" });
  await (store as any).seedSynthetic(DEMO_USER_ID).catch(() => null);
  await sql`insert into app_settings (key, value) values ('demo.seeded', '{"v":true}'::jsonb) on conflict (key) do nothing`;
}

export function ensureDemoReady() {
  if (!ready) banner("Preparing the demo database on this device (first visit: about 10–30 s)… / Préparation de la démo…");
  ready ??= seed().then(() => banner(), (e) => { console.error("[demo] seed failed", e); ready = null; throw e; });
  return ready;
}
