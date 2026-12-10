// End-to-end check of every payment mode against the local Smobilpay mock.
import { chromium } from "playwright";
import { createHmac } from "node:crypto";
const BASE = process.env.BASE || "http://localhost:8080";
const DESK = process.env.PAD_STAFF_PATH || "desk-e2e-7k3mqp9r";
const staff = (path) => BASE + "/" + DESK + (path.startsWith("/") ? path : "/" + path);
const MOCK = process.env.MOCK || "http://127.0.0.1:9099";
const CODE = process.env.BOOTSTRAP_CODE || "PAD-SETUP-7731";
const SHOTS = process.env.SHOTS || "/workspace/pad/screenshots-final";
function b32(s){const A="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let bits=0,v=0;const o=[];for(const c of s.toUpperCase()){const i=A.indexOf(c);if(i<0)continue;v=(v<<5)|i;bits+=5;if(bits>=8){o.push((v>>>(bits-8))&255);bits-=8;}}return Buffer.from(o);}
function totp(secret,t=Date.now()){const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(Math.floor(t/30000)));const h=createHmac("sha1",b32(secret)).update(b).digest();const off=h[h.length-1]&15;return String((h.readUInt32BE(off)&0x7fffffff)%1e6).padStart(6,"0");}
let lastStep = 0;
async function freshCode(secret) { // each TOTP step can be used once (replay protection)
  const step = () => Math.floor(Date.now() / 30000);
  while (step() <= lastStep) await new Promise((r) => setTimeout(r, 1000));
  lastStep = step(); return totp(secret);
}
const results = []; let failures = 0;
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mockState = async () => (await fetch(MOCK + "/__mock/state")).json();

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: "en-US", extraHTTPHeaders: { "Accept-Language": "en-US,en;q=0.9" } });
const p = await ctx.newPage();
await p.goto(BASE + "/how", { waitUntil: "networkidle" });
const call = (fn, data) => p.evaluate(async ([fn, data]) => { const api = await import("/src/lib/pad/api.ts"); try { return await api[fn](data === undefined ? undefined : { data }); } catch (e) { return { thrown: String(e?.message || e) }; } }, [fn, data]);
const pub = await (await b.newContext({ locale: "en-US", extraHTTPHeaders: { "Accept-Language": "en-US,en;q=0.9" } })).newPage();
await pub.goto(BASE + "/how", { waitUntil: "networkidle" });
const pcall = (fn, data) => pub.evaluate(async ([fn, data]) => { const api = await import("/src/lib/pad/api.ts"); try { return await api[fn](data === undefined ? undefined : { data }); } catch (e) { return { thrown: String(e?.message || e) }; } }, [fn, data]);

// Owner account + MFA
const email = `owner-${Date.now()}@pad-smart-access.cm`;
console.log("signup", await p.evaluate(async (email) => (await fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "E2e-Owner-" + Math.random().toString(36).slice(2) + "!", name: "Port Owner" }) })).status, email));
console.log("claim", JSON.stringify(await call("claimSuper", { fullName: "Port Owner", code: CODE })));
const en = await call("enrollMfa");
const mfaSecret = en.secret;
console.log("mfa", JSON.stringify(await call("confirmMfa", { code: await freshCode(mfaSecret) })));

const cat = await pcall("getCatalog");
const item = cat.items.find((i) => i.pricing === "flat" && i.status === "active");
let n = 0;
const buy = (phone, extra = {}) => pcall("purchase", { tariffItemId: item.id, accessDate: new Date(Date.now() + 3600e3).toISOString().slice(0, 10), holderName: "E2E Buyer", phone, idType: "none", method: "mtn", idempotencyKey: `e2e-${Date.now()}-${n++}`, simulationOutcome: "success", term: "day", ...extra });
async function pollUntil(ref, phone, pred, tries = 8) {
  let r;
  for (let i = 0; i < tries; i++) { r = await pcall("paymentStatus", { orderReference: ref, phone }); if (pred(r)) return r; await sleep(10500); }
  return r;
}

// 1. Simulated mode (default)
let s = await call("paymentSettings");
check("default mode is simulation", s.mode === "simulation", s.mode);
const sim = await buy("677100000");
check("simulated purchase issues SIMULATED ticket", sim.ok && sim.ticket && sim.ticket.watermark === "SIMULATED" && sim.environment === "simulation", `${sim.status} wm=${sim.ticket?.watermark}`);
check("no provider call in simulation", (await mockState()).calls.filter((c) => c.path.includes("collect")).length === 0);

await p.goto(staff("/admin/payments"), { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await p.screenshot({ path: `${SHOTS}/payments-mode-simulated-active-d.png`, fullPage: true });
// 2. Sandbox keys from env, connection test, switch
await p.goto(staff("/admin/payments/settings"), { waitUntil: "networkidle" }); await p.waitForTimeout(800);
const html = await p.content();
check("settings page never contains the secret", !html.includes("mock-secret-key") && !html.includes("mock-public-token"), "masked only");
s = await call("paymentSettings");
const sbx = s.environments.find((e) => e.environment === "api_test");
check("sandbox keys picked up from environment, masked", sbx.source === "environment" && sbx.tokenMasked?.endsWith("oken") && !JSON.stringify(s).includes("mock-secret-key"), sbx.tokenMasked);
let denied = await call("setPaymentMode", { mode: "api_test", code: "000000" });
check("cannot switch to sandbox before a passing test", !denied.ok, denied.error);
await p.getByTestId("test-api_test").click(); await p.waitForSelector('[data-testid="test-result-api_test"]', { timeout: 30000 }); await p.waitForTimeout(500);
await p.screenshot({ path: `${SHOTS}/payments-settings-sandbox-tested-d.png`, fullPage: true });
s = await call("paymentSettings");
check("sandbox connection test (ping + MTN/Orange cashout) passes", s.environments.find((e) => e.environment === "api_test").testPassing);
let r = await call("setPaymentMode", { mode: "api_test", code: await freshCode(mfaSecret) });
check("switch to sandbox with MFA", r.ok, JSON.stringify(r));

// 3. Sandbox purchases — every outcome
const ok0 = await buy("677200000");
check("sandbox purchase returns pending, no ticket yet", ok0.ok && !ok0.ticket && ok0.status === "pending" && ok0.provider === "smobilpay", ok0.status);
const st = await mockState();
const col = st.calls.filter((c) => c.path.endsWith("/collectstd"));
check("collect sent with 237 number, local serviceNumber, trid", col.length === 1 && col[0].body.customerPhonenumber === "237677200000" && col[0].body.serviceNumber === "677200000" && col[0].body.trid?.startsWith("pay"), JSON.stringify(col[0]?.body ?? {}).slice(0, 160));
// browser cannot decide: forged callback saying SUCCESS for a never-confirming payment
const pend = await buy("677200003");
const pendTx = (await mockState()).txs.find((t) => t.trid && t.scenario === "3");
await fetch(BASE + "/api/payments/smobilpay/callback", { method: "POST", headers: { "content-type": "application/json", "x-ptn": pendTx.ptn }, body: JSON.stringify({ status: "SUCCESS", trid: pendTx.trid, errorCode: 0 }) });
await sleep(1500);
const pendAfter = await pcall("paymentStatus", { orderReference: pend.orderReference, phone: "677200003" });
check("forged SUCCESS callback does not issue a ticket (server re-verifies)", !pendAfter.ticket && pendAfter.status === "pending", pendAfter.status);
const replay = await pcall("purchase", { tariffItemId: item.id, accessDate: new Date(Date.now() + 3600e3).toISOString().slice(0, 10), holderName: "E2E Buyer", phone: "677200000", idType: "none", method: "mtn", idempotencyKey: "e2e-replay-fixed", term: "day" });
const replay2 = await pcall("purchase", { tariffItemId: item.id, accessDate: new Date(Date.now() + 3600e3).toISOString().slice(0, 10), holderName: "E2E Buyer", phone: "677200000", idType: "none", method: "mtn", idempotencyKey: "e2e-replay-fixed", term: "day" });
const collectsForReplay = (await mockState()).txs.filter((t) => t.trid && replay.orderReference && t.trid).length;
check("same idempotency key → same order, collected once", replay.orderReference === replay2.orderReference && (await mockState()).calls.filter((c) => c.path.endsWith("/collectstd")).length === 3, `${replay.orderReference} / ${replay2.orderReference}`);
const scen = {};
for (const [d, phone] of [["1", "677200001"], ["2", "677200002"], ["4", "677200004"], ["5", "677200005"], ["7", "677200007"], ["8", "677200008"]]) scen[d] = { phone, res: await buy(phone) };
const paid = await pollUntil(ok0.orderReference, "677200000", (x) => x.ticket);
check("SUCCESS verified server-side → ticket issued, watermark TEST", Boolean(paid.ticket) && paid.ticket.watermark === "TEST" && paid.status === "succeeded", `${paid.status} wm=${paid.ticket?.watermark}`);
const fin = async (d, pred) => pollUntil(scen[d].res.orderReference, scen[d].phone, pred, 6);
let x = await fin("1", (y) => y.status !== "pending");
check("customer rejected (703202) → cancelled, no ticket", x.status === "cancelled" && x.reason === "customer_rejected" && !x.ticket, `${x.status}/${x.reason}`);
x = await fin("2", (y) => y.status !== "pending");
check("customer did not confirm (703201) → expired, no ticket", x.status === "expired" && !x.ticket, `${x.status}/${x.reason}`);
x = await fin("4", (y) => y.status !== "pending");
check("insufficient funds (703108) → failed, no ticket", x.status === "failed" && x.reason === "insufficient_balance" && !x.ticket, `${x.status}/${x.reason}`);
x = await fin("5", (y) => y.ticket);
check("pending then success → ticket after a later check", Boolean(x.ticket), x.status);
x = await fin("7", (y) => y.status !== "pending");
check("amount mismatch → held, no ticket", x.status === "amount_mismatch" && !x.ticket, x.status);
x = await fin("8", (y) => y.ticket);
check("success (to be reversed) → ticket issued", Boolean(x.ticket), x.status);
await sleep(10500);
const rec = await call("reconcilePayments");
const rev = await pcall("paymentStatus", { orderReference: scen["8"].res.orderReference, phone: scen["8"].phone });
check("operator reversal found by reconciliation → ticket reversed", rev.status === "reversed" && rev.ticket?.status === "reversed", `${rev.status} ticket=${rev.ticket?.status} (checked ${rec.checked})`);
// Scan rules in sandbox
let v = await call("verifyTicket", { query: paid.ticket.reference, networkOk: true });
check("sandbox ticket accepted at the gate while in sandbox mode", v.code === "eligible_entry", v.code);
// Purchase pending screen in the browser
await pub.goto(BASE + "/how", { waitUntil: "networkidle" });

// 4. Live
s = await call("paymentSettings");
denied = await call("setPaymentMode", { mode: "live", code: "000000", confirm: "GO LIVE" });
check("cannot go live without live keys", !denied.ok, denied.error);
await p.goto(staff("/admin/payments/settings"), { waitUntil: "networkidle" }); await p.waitForTimeout(800);
const live = p.getByTestId("keys-live");
await live.locator('input[name="token"]').fill("mock-public-token");
await live.locator('input[name="secret"]').fill("mock-secret-key");
await live.locator('input[name="code"]').fill(await freshCode(mfaSecret));
await live.getByRole("button", { name: /Save encrypted/ }).click(); await p.waitForTimeout(1500);
s = await call("paymentSettings");
const lv = s.environments.find((e) => e.environment === "live");
check("live keys saved encrypted, shown masked", lv.source === "admin" && lv.tokenMasked === "••••••••oken" && !JSON.stringify(s).includes("mock-secret-key"), lv.tokenMasked);
check("admin settings response never includes the secret", !(await p.content()).includes("mock-secret-key"));
denied = await call("setPaymentMode", { mode: "live", code: "000000", confirm: "GO LIVE" });
check("cannot go live before a passing live test", !denied.ok, denied.error);
await live.getByTestId("test-live").click(); await p.waitForSelector('[data-testid="test-result-live"]', { timeout: 30000 }); await p.waitForTimeout(500);
await p.screenshot({ path: `${SHOTS}/payments-settings-live-keys-d.png`, fullPage: true });
await p.setViewportSize({ width: 390, height: 844 }); await p.screenshot({ path: `${SHOTS}/payments-settings-live-keys-m.png`, fullPage: true }); await p.setViewportSize({ width: 1366, height: 900 });
denied = await call("setPaymentMode", { mode: "live", code: "000000", confirm: "go" });
check("cannot go live without typing GO LIVE", !denied.ok && /GO LIVE/.test(denied.error), denied.error);
denied = await call("setPaymentMode", { mode: "live", code: "123456", confirm: "GO LIVE" });
check("cannot go live with a wrong MFA code", !denied.ok, denied.error);
// Mode switch UI with typed confirmation
await p.goto(staff("/admin/payments"), { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await p.screenshot({ path: `${SHOTS}/payments-mode-sandbox-active-d.png`, fullPage: true });
await p.getByRole("button", { name: /Turn on live payments…/ }).click();
await p.locator('input[name="confirm"]').fill("GO LIVE");
await p.locator('[data-testid="mode-form"] input[name="code"]').fill(await freshCode(mfaSecret));
await p.screenshot({ path: `${SHOTS}/payments-mode-go-live-confirm-d.png`, fullPage: true });
await p.locator('[data-testid="mode-form"] button[type="submit"]').click();
await p.waitForTimeout(3000);
s = await call("paymentSettings");
check("owner switched to LIVE through the admin page (MFA + GO LIVE)", s.mode === "live", s.mode);
await p.goto(staff("/admin/payments"), { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await p.screenshot({ path: `${SHOTS}/payments-mode-live-active-d.png`, fullPage: true });
await p.goto(staff("/admin"), { waitUntil: "networkidle" }); await p.waitForTimeout(800);
const banner = await p.getByTestId("mode-banner").innerText().catch(() => "");
check("sitewide staff banner shows LIVE", /LIVE PAYMENTS/.test(banner), banner.slice(0, 60));
await p.screenshot({ path: `${SHOTS}/payments-live-banner-dashboard-d.png` });
const cfg = await pcall("getPublicConfig");
check("public config reports live / real money", cfg.paymentMode === "live" && cfg.realMoney === true);
const liveBuy = await buy("699300000", { method: "orange" });
const lc = (await mockState()).calls.filter((c) => c.path.endsWith("/cashout")).map((c) => c.query.serviceid);
check("Orange purchase uses Orange cash-out service 30053", lc.includes("30053"));
const livePaid = await pollUntil(liveBuy.orderReference, "699300000", (y) => y.ticket);
check("live purchase → ticket only after verified SUCCESS, no watermark, environment live", Boolean(livePaid.ticket) && livePaid.ticket.watermark == null && livePaid.environment === "live", `${livePaid.status} wm=${livePaid.ticket?.watermark}`);
v = await call("verifyTicket", { query: livePaid.ticket.reference, networkOk: true });
check("live ticket opens the gate", v.code === "eligible_entry", v.code);
v = await call("verifyTicket", { query: sim.ticket.reference, networkOk: true });
check("simulated ticket refused at the gate in live mode", v.screen === "red" && v.code === "not_live_ticket", v.code);
v = await call("verifyTicket", { query: paid.ticket.reference, networkOk: true });
check("sandbox ticket refused at the gate in live mode", v.screen === "red" && v.code === "not_live_ticket", v.code);
denied = await call("seedSynthetic");
check("synthetic data refused while live", !denied.ok, denied.error);
// UI: pending screen in the purchase wizard is covered by the poll; capture recover-free pending page
const cleared = await call("clearSmobilpayKeys", { environment: "live", code: "000000" });
check("cannot remove live keys while live", !cleared.ok, cleared.error);
// 5. Back to simulation (owner + MFA)
r = await call("setPaymentMode", { mode: "simulation", code: await freshCode(mfaSecret) });
check("owner switches back to simulation", r.ok, JSON.stringify(r));
const audit = await call("listAudit");
const actions = JSON.stringify(audit);
check("audit log records keys, tests and mode changes", ["payment.credentials_saved", "payment.connection_test", "payment.mode_changed", "payment.mode_denied", "payment.confirmed"].every((a) => actions.includes(a)));
await p.goto(staff("/admin/health"), { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await p.screenshot({ path: `${SHOTS}/admin-health-config-d.png`, fullPage: true });
console.log(`\n${results.length - failures}/${results.length} checks passed`);
await b.close();
process.exit(failures ? 1 : 0);
