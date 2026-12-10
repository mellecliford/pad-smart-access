#!/usr/bin/env node
// OPT-IN development seed. Never part of a production deployment.
//
// Creates a local owner account (random password + TOTP secret written to
// .dev-seed.local.json, which is git-ignored) and some simulated activity.
// Requirements: a LOCAL dev server started with PAD_DEV_TOOLS=1 and
// PAD_BOOTSTRAP_CODE=<code>, and the payment mode left on "Simulated".
//
//   PAD_DEV_TOOLS=1 PAD_BOOTSTRAP_CODE=dev-code PGLITE_DATA_DIR=./pad-data npm run dev
//   BOOTSTRAP_CODE=dev-code npm run seed:dev
import { chromium } from "playwright";
import { createHmac, randomBytes } from "node:crypto";
import fs from "node:fs";

const BASE = process.env.BASE || "http://localhost:8080";
if (process.env.NODE_ENV === "production") { console.error("Refusing: NODE_ENV=production."); process.exit(1); }
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) { console.error(`Refusing: ${BASE} is not a local server.`); process.exit(1); }
if (!process.env.BOOTSTRAP_CODE) { console.error("Set BOOTSTRAP_CODE to the dev server's PAD_BOOTSTRAP_CODE."); process.exit(1); }

function b32(s){const A="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let bits=0,v=0;const o=[];for(const c of s.toUpperCase()){const i=A.indexOf(c);if(i<0)continue;v=(v<<5)|i;bits+=5;if(bits>=8){o.push((v>>>(bits-8))&255);bits-=8;}}return Buffer.from(o);}
function totp(secret,t=Date.now()){const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(Math.floor(t/30000)));const h=createHmac("sha1",b32(secret)).update(b).digest();const off=h[h.length-1]&15;return String((h.readUInt32BE(off)&0x7fffffff)%1e6).padStart(6,"0");}

const email = process.env.DEV_OWNER_EMAIL || "dev-owner@localhost.test";
const password = `Dev-${randomBytes(9).toString("base64url")}!`;
const browser = await chromium.launch();
const page = await (await browser.newContext()).newPage();
await page.goto(BASE + "/how", { waitUntil: "networkidle" });
const call = (fn, data) => page.evaluate(async ([fn, data]) => { const api = await import("/src/lib/pad/api.ts"); try { return await api[fn](data === undefined ? undefined : { data }); } catch (e) { return { thrown: String(e?.message || e) }; } }, [fn, data]);
const status = await page.evaluate(async ([email, password]) => (await fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, name: "Development Owner" }) })).status, [email, password]);
if (status !== 200) { console.error(`Sign-up failed (HTTP ${status}). Use a fresh PGLITE_DATA_DIR or another DEV_OWNER_EMAIL.`); process.exit(1); }
const claim = await call("claimSuper", { fullName: "Development Owner", code: process.env.BOOTSTRAP_CODE });
if (!claim.ok) { console.error("Claim failed:", claim.error || claim.thrown); process.exit(1); }
const en = await call("enrollMfa");
const ok = await call("confirmMfa", { code: totp(en.secret) });
if (!ok.ok) { console.error("MFA failed:", ok.error || ok.thrown); process.exit(1); }
const seeded = await call("seedSynthetic");
fs.writeFileSync(".dev-seed.local.json", JSON.stringify({ base: BASE, email, password, totpSecret: en.secret, note: "Local development only. Delete with the data directory." }, null, 2), { mode: 0o600 });
console.log("Dev owner created; credentials in .dev-seed.local.json (git-ignored).");
console.log("Seed:", seeded.ok === false ? seeded.error : "simulated activity created");
await browser.close();
