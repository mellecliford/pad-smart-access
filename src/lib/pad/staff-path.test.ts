import assert from "node:assert/strict";
import test from "node:test";

process.env.PAD_STAFF_PATH = "desk-e2e-7k3mqp9r";

const { classifyStaffUrl, ipAllowed } = await import("./staff-path.server.ts");
const { isBlockedSocialPath } = await import("../auth/block-social.ts");
const { langFromTags, langFromAcceptLanguage } = await import("./lang-detect.ts");

test("unprefixed staff roots are blocked (same 404 path as a typo)", () => {
  for (const p of ["/admin", "/login", "/checkpoint", "/counter", "/supervisor", "/company", "/security", "/admin/payments"]) {
    assert.equal(classifyStaffUrl(p).kind, "block", p);
  }
});

test("the secret prefix rewrites only real staff roots", () => {
  const ok = classifyStaffUrl("/desk-e2e-7k3mqp9r/admin/payments");
  assert.equal(ok.kind, "staff");
  assert.equal(ok.rest, "/admin/payments");
  assert.equal(ok.prefix, "/desk-e2e-7k3mqp9r");
  assert.equal(classifyStaffUrl("/desk-e2e-7k3mqp9r/login").kind, "staff");
  assert.equal(classifyStaffUrl("/desk-e2e-7k3mqp9r").kind, "block");
  assert.equal(classifyStaffUrl("/desk-e2e-7k3mqp9r/buy").kind, "block");
  assert.equal(classifyStaffUrl("/wrong-prefix-xxxx/admin").kind, "public"); // not a staff root at [0]; wrong slug + admin is just an unknown public path (404 later)
});

test("public pages stay public", () => {
  for (const p of ["/", "/buy", "/verify", "/account", "/account/login", "/tariffs", "/ticket/PAD-2026-AAAA-BBBB"]) {
    assert.equal(classifyStaffUrl(p).kind, "public", p);
  }
});

test("IP allowlist matches addresses and CIDR, rejects others", () => {
  assert.equal(ipAllowed("41.202.1.9", "41.202.1.0/24"), true);
  assert.equal(ipAllowed("8.8.8.8", "41.202.1.0/24"), false);
  assert.equal(ipAllowed("10.1.2.3", "10.1.2.3,192.168.0.0/16"), true);
  assert.equal(ipAllowed("127.0.0.1", ""), true);
});

test("social login paths are blocked", () => {
  assert.equal(isBlockedSocialPath("/api/auth/sign-in/social"), true);
  assert.equal(isBlockedSocialPath("/api/auth/callback/google"), true);
  assert.equal(isBlockedSocialPath("/auth/popup"), true);
  assert.equal(isBlockedSocialPath("/api/auth/sign-in/email"), false);
  assert.equal(isBlockedSocialPath("/api/auth/get-session"), false);
});

test("first visit follows fr* / en* tags and defaults to French", () => {
  assert.equal(langFromTags(["fr-CM"]), "fr");
  assert.equal(langFromTags(["en-GB", "fr"]), "en");
  assert.equal(langFromTags(["de-DE"]), "fr");
  assert.equal(langFromAcceptLanguage("fr-FR,fr;q=0.9,en;q=0.8"), "fr");
  assert.equal(langFromAcceptLanguage("en-US,en;q=0.9"), "en");
  assert.equal(langFromAcceptLanguage(""), "fr");
});
