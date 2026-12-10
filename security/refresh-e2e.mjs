// Real page refreshes in headless Chromium: the page must stay on the same step,
// keep the selection, restore the draft (never the ID number), and clear it on submit.
import { chromium } from "playwright";
import { createHmac } from "node:crypto";
const BASE = process.env.BASE || "http://localhost:8080";
const DESK = process.env.PAD_STAFF_PATH || "desk-e2e-7k3mqp9r";
const staff = (path) => BASE + "/" + DESK + (path.startsWith("/") ? path : "/" + path);
const CODE = process.env.BOOTSTRAP_CODE || "PAD-SETUP-7731";
const SHOTS = process.env.SHOTS || "/workspace/pad/screenshots-final";
function b32(s){const A="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let bits=0,v=0;const o=[];for(const c of s.toUpperCase()){const i=A.indexOf(c);if(i<0)continue;v=(v<<5)|i;bits+=5;if(bits>=8){o.push((v>>>(bits-8))&255);bits-=8;}}return Buffer.from(o);}
function totp(secret,t=Date.now()){const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(Math.floor(t/30000)));const h=createHmac("sha1",b32(secret)).update(b).digest();const off=h[h.length-1]&15;return String((h.readUInt32BE(off)&0x7fffffff)%1e6).padStart(6,"0");}
let lastStep = 0;
async function freshCode(secret) { const step = () => Math.floor(Date.now() / 30000); while (step() <= lastStep) await new Promise((r) => setTimeout(r, 1000)); lastStep = step(); return totp(secret); }
const results = []; let failures = 0;
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stepLabel = async (p) => (await p.locator("text=/^Step \\d \\/ 5$/").first().textContent().catch(() => "")) ?? "";
const reload = async (p) => { await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(900); };
const url = (p) => new URL(p.url());

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: "en-US", extraHTTPHeaders: { "Accept-Language": "en-US,en;q=0.9" } });
const p = await ctx.newPage();

// ---- Public buy flow (truck) ----
await p.goto(BASE + "/buy", { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await p.getByRole("button", { name: /Weekly/ }).click();
await p.getByRole("button", { name: "Continue" }).click(); await p.waitForTimeout(400);
check("step and period go into the URL", url(p).searchParams.get("step") === "1" && url(p).searchParams.get("term") === "week", p.url());
await reload(p);
check("refresh on step 2 stays on step 2", (await stepLabel(p)) === "Step 2 / 5", await stepLabel(p));
await p.getByRole("button", { name: /^Vehicle access/ }).first().click(); await p.waitForTimeout(300);
await p.getByRole("button", { name: /over 3\.5 t/ }).click(); await p.waitForTimeout(300);
await reload(p);
if (await p.getByRole("button", { name: /^0 to 12 hours/ }).count()) { await p.getByRole("button", { name: /^0 to 12 hours/ }).click(); await p.waitForTimeout(300); await reload(p); }
check("refresh keeps service and tariff selection", url(p).searchParams.get("service") === "vehicle" && (url(p).searchParams.get("item") ?? "").length > 0 && (await p.getByRole("button", { name: /over 3\.5 t/ }).getAttribute("class")).includes("border-teal"), p.url());
check("access date starts empty on a new form", (await p.getByTestId("access-date").inputValue()) === "");
check("Continue stays disabled until a date is chosen", await p.getByRole("button", { name: "Continue" }).isDisabled());
await p.getByTestId("access-date").fill("2026-12-15");
await p.getByRole("button", { name: "Continue" }).click(); await p.waitForTimeout(400);
check("vehicle fields shown for a vehicle tariff", await p.getByTestId("vehicle-fields").isVisible());
await p.getByLabel("Driver's full name").fill("Jean-Pierre Mbarga");
await p.getByLabel("Mobile number").fill("677445566");
await p.getByLabel("Document number").fill("112233445566");
await p.getByLabel(/Registration \(plate number\)/).fill("lt 482 ac");
await p.getByLabel("Vehicle type").selectOption("tractor_trailer");
await p.getByLabel("Make").fill("Renault");
await p.getByLabel("Model").fill("Kerax 440");
await p.getByLabel("Colour").fill("White");
await p.getByLabel(/Gross vehicle weight/).fill("38,5");
await p.getByLabel("Axles").fill("5");
await p.getByLabel("Length (m)").fill("16,5");
await p.getByLabel("Cargo").fill("Two 6 m containers, cocoa");
await p.waitForTimeout(700);
const stored = await p.evaluate(() => JSON.stringify(sessionStorage));
check("draft autosaved to sessionStorage", stored.includes("Jean-Pierre Mbarga") && stored.includes("LT 482 AC"));
check("full ID number never stored in the browser", !stored.includes("112233445566") && !(await p.evaluate(() => JSON.stringify(localStorage))).includes("112233445566"));
check("gross weight shown in tonnes and kg", (await p.locator("text=/= 38.5 t \\(38.500 kg\\)/").count()) === 1);
await reload(p);
check("refresh on the details step stays there", (await stepLabel(p)) === "Step 3 / 5", await stepLabel(p));
check("draft restored notice shown", await p.getByTestId("draft-restored").isVisible());
check("driver and vehicle fields restored", (await p.getByLabel("Driver's full name").inputValue()) === "Jean-Pierre Mbarga" && (await p.getByLabel(/Registration/).inputValue()) === "LT 482 AC" && (await p.getByLabel(/Gross vehicle weight/).inputValue()) === "38,5" && (await p.getByLabel("Axles").inputValue()) === "5");
check("ID number is NOT restored (must be re-entered)", (await p.getByLabel("Document number").inputValue()) === "");
await p.screenshot({ path: `${SHOTS}/refresh-draft-restored-d.png`, fullPage: true });
// light-vehicle tariff with 38.5 t must be refused
await p.getByLabel("Document number").fill("112233445566");
await p.getByRole("button", { name: "Review" }).click(); await p.waitForTimeout(300);
check("review shows metric specs", (await p.locator("text=38.5 t").count()) > 0 && (await p.locator("text=16.5 m").count()) > 0);
await p.getByRole("button", { name: "Pay" }).click(); await p.waitForTimeout(300);
check("payment step in URL", url(p).searchParams.get("step") === "4");
await p.goBack(); await p.waitForTimeout(500);
check("browser Back goes to the previous step, not off the page", (await stepLabel(p)) === "Step 4 / 5" && url(p).pathname === "/buy", await stepLabel(p));
await p.goForward(); await p.waitForTimeout(500);
await reload(p);
check("refresh on payment step returns to details only because the ID number is not stored", (await stepLabel(p)) === "Step 3 / 5" && await p.getByTestId("reenter-id").isVisible(), await stepLabel(p));
await p.getByLabel("Document number").fill("112233445566");
await p.getByRole("button", { name: "Review" }).click();
await p.getByRole("button", { name: "Pay" }).click(); await p.waitForTimeout(300);
await p.getByRole("button", { name: /^Confirm/ }).click();
await p.waitForSelector("[data-card-kind]", { timeout: 30000 }); await p.waitForTimeout(800);
check("truck ticket issued with the truck card", (await p.locator("[data-card-kind]").first().getAttribute("data-card-kind")) === "truck");
check("plate is the card hero", ((await p.getByTestId("plate-hero").first().textContent()) ?? "").includes("LT482AC") || ((await p.getByTestId("plate-hero").first().textContent()) ?? "").includes("LT 482 AC"));
await sleep(600);
const after = await p.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("pad:draft")));
check("draft cleared after successful purchase", !after.includes("pad:draft:v1:buy"), after.join(","));
await reload(p);
check("refresh after purchase starts clean (no stale draft)", !(await p.getByTestId("draft-restored").isVisible().catch(() => false)) && (await stepLabel(p)) === "Step 1 / 5", await stepLabel(p));

// ---- Server rejects a light-vehicle tariff with a 38.5 t declared weight ----
const call = (fn, data) => p.evaluate(async ([fn, data]) => { const api = await import("/src/lib/pad/api.ts"); try { return await api[fn](data === undefined ? undefined : { data }); } catch (e) { return { thrown: String(e?.message || e) }; } }, [fn, data]);
const cat = await call("getCatalog");
const light = cat.items.find((i) => /up to 3\.5/.test(i.nameEn));
const bad = await call("purchase", { tariffItemId: light.id, band: light.pricing === "bands" ? "0_12" : undefined, accessDate: new Date().toISOString().slice(0, 10), holderName: "Test Driver", phone: "677000111", idType: "none", method: "mtn", idempotencyKey: `rf-${Date.now()}`, simulationOutcome: "success", term: "day", vehiclePlate: "CE 100 AA", vehicleType: "truck", vehicleGrossKg: 38500 });
check("server refuses 38.5 t on the up-to-3.5 t tariff", bad.ok === false && /3\.5 t/.test(bad.error ?? ""), bad.error);
const noPlate = await call("purchase", { tariffItemId: light.id, band: light.pricing === "bands" ? "0_12" : undefined, accessDate: new Date().toISOString().slice(0, 10), holderName: "Test Driver", phone: "677000111", idType: "none", method: "mtn", idempotencyKey: `rf2-${Date.now()}`, simulationOutcome: "success", term: "day" });
check("server requires a plate for vehicle tickets", noPlate.ok === false && /plate/i.test(noPlate.error ?? ""), noPlate.error);

// ---- Mobile: refresh mid-form ----
const m = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-US", extraHTTPHeaders: { "Accept-Language": "en-US,en;q=0.9" } })).newPage();
await m.goto(BASE + "/buy?service=personal&term=day&step=1", { waitUntil: "networkidle" }); await m.waitForTimeout(800);
await m.locator("button.block.w-full").first().click(); await m.waitForTimeout(300);
if (await m.getByRole("button", { name: /^0 to 12 hours/ }).count()) await m.getByRole("button", { name: /^0 to 12 hours/ }).click();
await m.getByTestId("access-date").fill("2026-12-15");
await m.getByRole("button", { name: "Continue" }).click(); await m.waitForTimeout(400);
await m.getByLabel("Full legal name").fill("Aïcha Ngo Bassong");
await m.getByLabel("Mobile number").fill("699112233");
await m.waitForTimeout(700);
await reload(m);
check("mobile: refresh keeps step and draft", (await stepLabel(m)) === "Step 3 / 5" && (await m.getByLabel("Full legal name").inputValue()) === "Aïcha Ngo Bassong");
await m.screenshot({ path: `${SHOTS}/refresh-draft-restored-m.png`, fullPage: true });
await m.getByRole("button", { name: "Clear" }).click(); await m.waitForTimeout(700);
check("Clear empties the form and the stored draft", (await m.getByLabel("Full legal name").inputValue().catch(() => "")) === "" && !(await m.evaluate(() => Object.keys(sessionStorage).includes("pad:draft:v1:buy"))));

// ---- Staff: counter wizard + admin form + sign-in return ----
const email = `refresh-${Date.now()}@pad-smart-access.cm`;
await p.goto(BASE + "/how", { waitUntil: "networkidle" });
await p.evaluate(async (email) => (await fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "Rf-Owner-" + Math.random().toString(36).slice(2) + "!", name: "Port Owner" }) })).status, email);
const claim = await call("claimSuper", { fullName: "Port Owner", code: CODE });
if (claim?.ok) { const en = await call("enrollMfa"); await call("confirmMfa", { code: await freshCode(en.secret) }); }
check("staff account ready", Boolean(claim?.ok), JSON.stringify(claim));
await p.goto(staff("/counter?term=day&service=personal&step=1"), { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
await reload(p);
check("counter: refresh stays on the counter at the same step", url(p).pathname === "/" + DESK + "/counter" && (await stepLabel(p)) === "Step 2 / 5", `${url(p).pathname} ${await stepLabel(p)}`);
await p.goto(staff("/admin/companies"), { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
await p.getByPlaceholder("Company name").fill("Transports Ndokoti SARL");
await p.waitForTimeout(700);
await reload(p); await p.waitForTimeout(800);
check("admin form: refresh keeps the page and restores the draft", url(p).pathname === "/" + DESK + "/admin/companies" && (await p.getByPlaceholder("Company name").inputValue()) === "Transports Ndokoti SARL" && await p.getByTestId("draft-restored").isVisible());
await p.getByRole("button", { name: "Add", exact: true }).click(); await p.waitForTimeout(1200);
check("admin draft cleared on submit", !(await p.evaluate(() => Object.keys(sessionStorage).includes("pad:draft:v1:admin-company"))));
// Signed-out refresh of a staff page returns to the same page after sign-in.
const anon = await (await b.newContext({ locale: "en-US", extraHTTPHeaders: { "Accept-Language": "en-US,en;q=0.9" } })).newPage();
await anon.goto(staff("/counter?step=2&service=vehicle"), { waitUntil: "networkidle" }); await anon.waitForTimeout(1500);
const lu = new URL(anon.url());
check("signed-out staff page sends to login with a same-site return path", lu.pathname === "/" + DESK + "/login" && lu.searchParams.get("next") === "/" + DESK + "/counter?step=2&service=vehicle", anon.url());
await anon.goto(staff("/login?next=https://evil.example/"), { waitUntil: "networkidle" });
check("login ignores off-site return paths", !(await anon.content()).includes("evil.example\""));

// ---- Service worker: no "/" fallback, no staff-page caching ----
const sw = await (await fetch(BASE + "/sw.js")).text();
check("service worker never falls back to the home page", !sw.includes('caches.match("/")') && sw.includes("pad-shell-v4"));
check("service worker caches public pages only, by path", sw.includes("OFFLINE_PAGES") && !/OFFLINE_PAGES = \[[^\]]*(admin|counter|checkpoint|security|company)/.test(sw));

await b.close();
console.log(JSON.stringify({ passed: results.length - failures, failed: failures, total: results.length }));
import("node:fs").then((fs) => fs.writeFileSync(new URL("./results-refresh.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), results }, null, 2)));
process.exitCode = failures ? 1 : 0;
