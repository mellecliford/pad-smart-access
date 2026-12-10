// PAD Smart Access — attacker test harness. Run against a LOCAL dev server only.
// Usage: node security/attack.mjs [baseUrl]   (default http://localhost:8080)
import { chromium } from "playwright";
import { createHmac } from "node:crypto";
const BASE = process.argv[2] || "http://localhost:8080";
const results = [];
const log = (id, title, vulnerable, proof) => { results.push({ id, title, vulnerable, proof }); console.log(`${vulnerable ? "VULNERABLE" : "SAFE      "} ${id} ${title}\n           ${proof}`); };

function b32(s){const A="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let bits=0,v=0;const o=[];for(const c of s.toUpperCase()){const i=A.indexOf(c);if(i<0)continue;v=(v<<5)|i;bits+=5;if(bits>=8){o.push((v>>>(bits-8))&255);bits-=8;}}return Buffer.from(o);}
function totp(secret,t=Date.now()){const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(Math.floor(t/30000)));const h=createHmac("sha1",b32(secret)).update(b).digest();const off=h[h.length-1]&15;return String((h.readUInt32BE(off)&0x7fffffff)%1e6).padStart(6,"0");}
function fnvControl(ref){let n=2166136261;for(const ch of ref)n=Math.imul(n^ch.charCodeAt(0),16777619);return (n>>>0).toString(36).toUpperCase().padStart(6,"0").slice(0,6);}

const browser = await chromium.launch();
async function session() {
  const ctx = await browser.newContext({ locale: "en-US", extraHTTPHeaders: { "Accept-Language": "en-US,en;q=0.9" } });
  const page = await ctx.newPage();
  await page.goto(BASE + "/how", { waitUntil: "networkidle" });
  const call = (fn, data) => page.evaluate(async ([fn, data]) => {
    const api = await import("/src/lib/pad/api.ts");
    try { return await api[fn](data === undefined ? undefined : { data }); } catch (e) { return { thrown: String(e?.message || e) }; }
  }, [fn, data]);
  const signUp = (email, name) => page.evaluate(async ([email, name]) => {
    const r = await fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "Str0ng-Pass-2026!", name }) });
    return r.status;
  }, [email, name]);
  return { ctx, page, call, signUp };
}

const victimPhone = "6" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
const pub = await session();
const cat = await pub.call("getCatalog");
const item = cat.items.find((i) => i.pricing === "flat" && i.status === "active") || cat.items[0];
const bought = await pub.call("purchase", {
  tariffItemId: item.id, accessDate: new Date(Date.now() + 3600e3).toISOString().slice(0, 10),
  holderName: "Victim Test", phone: victimPhone, idType: "cni", idNumber: "123456789012",
  method: "mtn", idempotencyKey: "atk-" + Date.now(), simulationOutcome: "success", term: "day",
});
const ref = bought?.ticket?.reference;
console.log("setup: victim ticket", ref, "phone", victimPhone, "status", bought?.status);

// A1 Broken access control: phone number alone lists tickets + full ID number
{
  const r = await pub.call("findTickets", { phone: victimPhone });
  const leaked = r.ok && r.tickets?.[0];
  const id = leaked?.idNumber;
  const owner = await pub.call("findTickets", { phone: victimPhone, secret: ref.slice(-4) });
  log("A1", "Phone number alone discloses tickets & full national ID number", Boolean(leaked), leaked ? `findTickets(phone) returned ${r.tickets.length} ticket(s); idNumber=${id ?? "(not returned)"} holder=${leaked.holderName}` : `phone-only lookup blocked: "${r.error || r.thrown}"; owner with code ${ref.slice(-4)} still finds ${owner.tickets?.length ?? 0} ticket(s), idNumber=${owner.tickets?.[0]?.idNumber ?? null}`);
}
// A2 getTicket returns full ID number
{
  const r = await pub.call("getTicket", { reference: ref, phone: victimPhone });
  log("A2", "Public ticket view returns full ID number (should be masked)", r.ok && r.ticket?.idNumber === "123456789012", `idNumber=${r.ticket?.idNumber ?? null} idMasked=${r.ticket?.idMasked ?? null}`);
}
// A3 Rate-limit bypass on ticket lookup by reformatting the same phone
{
  let okCount = 0, blocked = 0;
  const variants = [];
  for (let i = 0; i < 30; i++) variants.push(i % 3 === 0 ? `+237${victimPhone}` : i % 3 === 1 ? `237 ${victimPhone}`.replace(/(\d{3})$/, " $1") + " ".repeat(i) : victimPhone.replace(/(\d{3})(\d{3})/, "$1 $2") + "-".repeat(i % 5));
  for (const v of variants) { const r = await pub.call("getTicket", { reference: ref, phone: v }); if (r.ok) okCount++; else blocked++; }
  log("A3", "Rate limit keyed on raw phone string (bypass by reformatting)", okCount >= 30, `${okCount}/30 reformatted lookups succeeded within one 10-min window (per-phone limit after fix: 20 incl. the A2 lookup, all variants share one key; before fix every variant got its own counter)`);
}
// A4 Enumeration: phone-only lookups are not limited per client
{
  let answered = 0;
  for (let i = 0; i < 40; i++) { const r = await pub.call("findTickets", { phone: "69" + String(1000000 + i * 7919).slice(0, 7) }); if (r.ok || /No ticket/.test(r.error || "")) answered++; }
  log("A4", "No per-client throttle: attacker can sweep phone numbers", answered >= 40, `${answered}/40 different numbers answered without throttling`);
}
// A5 Card forgery: the visual control code is an unkeyed public hash
{
  const fake = "PAD-2026-ABCD-EFGH";
  const r = ref ? fnvControl(ref) : "";
  const printed = bought.ticket?.control || r;
  log("A5", "Card security code is computable by anyone (FNV hash of reference)", printed === r, `forger's offline guess=${r}; code printed on genuine card=${printed}${printed === r ? " (MATCH: forgeable)" : " (keyed HMAC: forger cannot compute)"}`);
}
// A6 Client chooses the payment outcome
{
  const r = await pub.call("purchase", {
    tariffItemId: item.id, accessDate: new Date(Date.now() + 3600e3).toISOString().slice(0, 10),
    holderName: "Outcome Pick", phone: "677000111", idType: "none", method: "orange",
    idempotencyKey: "atk2-" + Date.now(), simulationOutcome: "amount_mismatch", term: "day",
  });
  log("A6", "Public client can choose the payment provider outcome", r.status === "amount_mismatch", `requested amount_mismatch -> server returned status=${r.status}`);
}
// A7 Security headers
{
  const res = await fetch(BASE + "/");
  const h = (k) => res.headers.get(k);
  const missing = ["content-security-policy", "x-content-type-options", "referrer-policy", "permissions-policy"].filter((k) => !h(k));
  if (!/frame-ancestors/.test(h("content-security-policy") || "") && !h("x-frame-options")) missing.push("frame-ancestors/x-frame-options");
  log("A7", "Missing HTTP security headers (clickjacking, MIME sniffing, CSP)", missing.length > 0, missing.length ? `missing: ${missing.join(", ")}` : "all present");
}
// A8 SQL injection probes
{
  const r1 = await pub.call("getTicket", { reference: "' OR '1'='1", phone: "' OR '1'='1' --" });
  const r2 = await pub.call("findTickets", { phone: "1' OR 1=1 --" });
  log("A8", "SQL injection in public lookups", Boolean(r1.ok || r2.ok), `getTicket ok=${!!r1.ok}, findTickets ok=${!!r2.ok} (queries are parameterised)`);
}
// A9 Stored XSS through holder name
{
  const xss = '<img src=x onerror="window.__pwned=1">';
  const r = await pub.call("purchase", { tariffItemId: item.id, accessDate: new Date(Date.now() + 3600e3).toISOString().slice(0, 10), holderName: xss, phone: "699111222", idType: "none", method: "mtn", idempotencyKey: "atk3-" + Date.now(), simulationOutcome: "success", term: "day" });
  const p = pub.page; await p.evaluate(([ref]) => { sessionStorage.setItem(`pad-phone-${ref}`, "699111222"); }, [r.ticket?.reference]);
  await p.goto(`${BASE}/ticket/${r.ticket?.reference}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
  const pwned = await p.evaluate(() => Boolean(window.__pwned));
  log("A9", "Stored XSS via holder name on the card page", pwned, `payload rendered as text, script executed=${pwned}`);
}
// A10 Oversized / fake photo upload
{
  const r = await pub.call("purchase", { tariffItemId: item.id, accessDate: new Date(Date.now() + 3600e3).toISOString().slice(0, 10), holderName: "Upload Test", phone: "699333444", idType: "none", method: "mtn", idempotencyKey: "atk4-" + Date.now(), simulationOutcome: "success", term: "day", photoMime: "image/png", photoBase64: Buffer.from("<svg onload=alert(1)>" + "A".repeat(100)).toString("base64") });
  log("A10", "Upload of non-image disguised as PNG", Boolean(r.ok && r.ticket), `server answer: ${r.error || r.status}`);
}

// Staff-side attacks
const admin = await session();
const adminEmail = `boss${Date.now()}@pad.test`;
await admin.signUp(adminEmail, "Boss");
const claim = await admin.call("claimSuper", { fullName: "First Visitor" });
if (!claim.ok && process.env.BOOTSTRAP_CODE) {
  const withCode = await admin.call("claimSuper", { fullName: "Owner", code: process.env.BOOTSTRAP_CODE });
  console.log("  owner with the set-up code ->", JSON.stringify(withCode));
}
log("B1", "First account to arrive can claim super-admin (no bootstrap secret)", claim.ok === true, `claimSuper -> ${JSON.stringify(claim)}`);
let secret = null;
const en = await admin.call("enrollMfa");
secret = en.secret;
if (secret) await admin.call("confirmMfa", { code: totp(secret) });

// D1 Public email sign-up must not grant staff
{
  const stranger = await session();
  const email = `public${Date.now()}@pad.test`;
  const status = await stranger.signUp(email, "Public User");
  const access = await stranger.call("myAccess");
  const dash = await stranger.call("dashboard");
  const claimNo = await stranger.call("claimSuper", { fullName: "Would-be Admin" });
  const staffish = Boolean(access?.profile) || dash?.ok === true || claimNo?.ok === true;
  log("D1", "Unauthenticated POST to /api/auth/sign-up/email creates a staff-capable user", staffish, `sign-up HTTP ${status}; myAccess.profile=${access?.profile ? JSON.stringify(access.profile) : "none"}; dashboard=${dash?.error || dash?.thrown || (dash?.ok ? "ok" : "denied")}; claimSuper(no code)=${JSON.stringify(claimNo).slice(0, 160)}`);
  await stranger.ctx.close();
}

// B3 TOTP replay
if (secret) {
  const c = totp(secret, Date.now() + 30000);
  const a = await admin.call("stepUp", { code: c }); const b = await admin.call("stepUp", { code: c });
  log("B3", "Same MFA code can be replayed", Boolean(a.ok && b.ok), `first=${!!a.ok} second=${!!b.ok}`);
}
// B2 TOTP brute force on step-up
{
  let tries = 0, blocked = false;
  for (let i = 0; i < 25; i++) { const r = await admin.call("stepUp", { code: String(100000 + i) }); tries++; if (/Too many/i.test(r.error || r.thrown || "")) { blocked = true; break; } }
  log("B2", "Step-up MFA code can be brute-forced (no attempt limit)", !blocked, `${tries} wrong codes accepted for checking, lockout=${blocked}`);
}
// B4 Privilege escalation: system_admin can mint a super_admin
{
  const sys = await session(); const sysEmail = `sys${Date.now()}@pad.test`; await sys.signUp(sysEmail, "Sys");
  const mal = await session(); const malEmail = `mal${Date.now()}@pad.test`; await mal.signUp(malEmail, "Mal");
  await admin.call("stepUp", { code: totp(secret, Date.now() + 30000) });
  const as = await admin.call("assignStaff", { email: sysEmail, role: "system_admin", fullName: "Sys Admin" });
  const e2 = await sys.call("enrollMfa"); if (e2.secret) await sys.call("confirmMfa", { code: totp(e2.secret) });
  const esc = await sys.call("assignStaff", { email: malEmail, role: "super_admin", fullName: "Escalated" });
  const bogus = await sys.call("assignStaff", { email: malEmail, role: "root_god_mode", fullName: "Bogus" });
  log("B4", "system_admin can grant super_admin (vertical privilege escalation)", esc.ok === true, `assign sys=${JSON.stringify(as)}; sys->super_admin: ${JSON.stringify(esc)}; arbitrary role: ${JSON.stringify(bogus)}`);
  await sys.ctx.close(); await mal.ctx.close();
}
// B5 Unauthenticated call to staff API
{
  const r = await pub.call("dashboard");
  log("B5", "Staff API callable without login", !r.thrown && !r.error, `dashboard without session -> ${r.thrown || r.error || "DATA RETURNED"}`);
}
// B6 Forged QR accepted at the checkpoint (reference alone, no signature)
{
  const r = await admin.call("verifyTicket", { query: ref, networkOk: true });
  const forged = await admin.call("verifyTicket", { query: `PAD2.${ref}.AAAAAAAAAA`, networkOk: true });
  const t = bought;
  const genuine = t.ticket?.qrPayload && t.ticket.qrPayload !== ref ? await admin.call("verifyTicket", { query: t.ticket.qrPayload, networkOk: true }) : null;
  log("B6", "QR is unsigned: a forged/altered QR cannot be told apart", !r.signature, `bare ref -> ${r.screen}/${r.code} sig=${r.signature ?? "none"}; forged-signature QR -> ${forged.screen}/${forged.code}; genuine signed QR -> ${genuine ? genuine.screen + "/" + genuine.code + " sig=" + genuine.signature : "n/a"}`);
}
// C1–C4 Payments: keys, live switch and status checks
{
  const fin = await session(); const finEmail = `fin${Date.now()}@pad.test`; await fin.signUp(finEmail, "Fin");
  await admin.call("assignStaff", { email: finEmail, role: "finance_admin", fullName: "Finance Admin" });
  const e3 = await fin.call("enrollMfa"); if (e3.secret) await fin.call("confirmMfa", { code: totp(e3.secret) });
  const keys = await fin.call("saveSmobilpayKeys", { environment: "live", token: "attacker-token-123", secret: "attacker-secret-123", code: totp(e3.secret, Date.now() + 30000) });
  log("C1", "Non-owner staff with payment rights can replace the Smobilpay keys", keys.ok === true, `finance_admin saveSmobilpayKeys -> ${JSON.stringify(keys).slice(0, 160)}`);
  const live = await fin.call("setPaymentMode", { mode: "live", code: totp(e3.secret, Date.now() + 30000), confirm: "GO LIVE" });
  log("C2", "Non-owner staff can turn live payments on", live.ok === true, `finance_admin setPaymentMode(live) -> ${JSON.stringify(live).slice(0, 160)}`);
  const anon = await pub.call("paymentSettings");
  const anonMode = await pub.call("setPaymentMode", { mode: "live", code: "123456", confirm: "GO LIVE" });
  log("C3", "Payment settings readable or changeable without login", !(anon.thrown || anon.error) || anonMode.ok === true, `paymentSettings -> ${anon.thrown || anon.error}; setPaymentMode -> ${anonMode.thrown || anonMode.error}`);
  const other = await pub.call("paymentStatus", { orderReference: bought.orderReference, phone: "699000999" });
  const cb = await fetch(BASE + "/api/payments/smobilpay/callback", { method: "POST", headers: { "content-type": "application/json", "x-ptn": "99999" }, body: JSON.stringify({ status: "SUCCESS", trid: "pay_x" }) });
  const cbBody = await cb.text();
  log("C4", "Payment status leaks to a wrong phone / callback reveals data", other.ok === true || cbBody.length > 0, `paymentStatus(wrong phone) -> ${other.error || other.thrown}; forged callback -> HTTP ${cb.status}, ${cbBody.length} bytes`);
}
const fs = await import("node:fs");
fs.writeFileSync(new URL(`./results-${process.env.LABEL || "run"}.json`, import.meta.url), JSON.stringify(results, null, 2));
await browser.close();
