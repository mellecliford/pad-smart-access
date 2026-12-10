import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { s3pAuthorization, s3pBaseString, s3pSignature, signableParams, assertSafeBaseUrl, cmPhone, describeErrorCode } from "./smobilpay.server.ts";

// Official vectors from https://apidocs.smobilpay.com/s3papi/Authentication.1578338286.html
const creds = { token: "xvz1evFS4wEEPTGEFPHBog", secret: "MySecretKey" };
const auth = (nonce: string) => ({ s3pAuth_nonce: nonce, s3pAuth_signature_method: "HMAC-SHA1", s3pAuth_timestamp: "1361281946", s3pAuth_token: creds.token });

describe("S3P signature (official documentation vectors)", () => {
  it("POST /quotestd base string and signature", () => {
    const base = s3pBaseString("POST", "https://dev.smobilpay.com/s3p/v2/quotestd", { amount: "1000", payItemId: "SPAY-DEV-958-AES-100013333-10010", ...auth("634968823463411609") });
    assert.equal(base, "POST&https%3A%2F%2Fdev.smobilpay.com%2Fs3p%2Fv2%2Fquotestd&amount%3D1000%26payItemId%3DSPAY-DEV-958-AES-100013333-10010%26s3pAuth_nonce%3D634968823463411609%26s3pAuth_signature_method%3DHMAC-SHA1%26s3pAuth_timestamp%3D1361281946%26s3pAuth_token%3Dxvz1evFS4wEEPTGEFPHBog");
    assert.equal(s3pSignature(base, creds.secret), "1CLm+TQLwelkE+5Za+Vi+7G5M8U=");
  });
  it("GET /bill signature (query parameters signed, query stripped from URL)", () => {
    const base = s3pBaseString("GET", "https://dev.smobilpay.com/s3p/v2/bill?serviceNumber=TestId&merchant=TESTMERC&serviceid=99999", { serviceNumber: "TestId", merchant: "TESTMERC", serviceid: "99999", ...auth("634968823463411611") });
    assert.equal(s3pSignature(base, creds.secret), "wff4LW5sueJe0K4Uzk7fHrjElGk=");
  });
  it("full Authorization header matches the documented example", () => {
    const h = s3pAuthorization({ method: "POST", url: "https://dev.smobilpay.com/s3p/v2/quotestd", params: { payItemId: "SPAY-DEV-958-AES-100013333-10010", amount: 1000 }, creds, nonce: "634968823463411609", timestamp: 1361281946 });
    assert.match(h, /^s3pAuth,s3pAuth_nonce="634968823463411609",s3pAuth_signature="1CLm\+TQLwelkE\+5Za\+Vi\+7G5M8U=",s3pAuth_signature_method="HMAC-SHA1",s3pAuth_timestamp="1361281946",s3pAuth_token="xvz1evFS4wEEPTGEFPHBog"$/);
  });
  it("uppercase keys sort before lowercase; nulls are not signed", () => {
    const base = s3pBaseString("GET", "https://x.test/v2/a", signableParams({ b: 1, B: 2, a: null }));
    assert.equal(base, "GET&https%3A%2F%2Fx.test%2Fv2%2Fa&B%3D2%26b%3D1");
  });
});

describe("Smobilpay helpers", () => {
  it("base URL must be https (loopback http allowed for the local mock)", () => {
    assert.equal(assertSafeBaseUrl("https://s3p.smobilpay.staging.maviance.info/v2/"), "https://s3p.smobilpay.staging.maviance.info/v2");
    assert.equal(assertSafeBaseUrl("http://127.0.0.1:9099/v2"), "http://127.0.0.1:9099/v2");
    assert.throws(() => assertSafeBaseUrl("http://evil.example/v2"));
    assert.throws(() => assertSafeBaseUrl("https://user:pw@s3p.example/v2"));
  });
  it("phone normalisation and error mapping", () => {
    assert.deepEqual(cmPhone("+237 6 77 12 34 56"), { local: "677123456", intl: "237677123456" });
    assert.equal(describeErrorCode(703202).status, "cancelled");
    assert.equal(describeErrorCode(703201).status, "expired");
    assert.equal(describeErrorCode(703108).reason, "insufficient_balance");
  });
});

describe("SmobilpayClient against the local mock (signature verified by the mock)", async () => {
  const { startMock } = await import("../../../scripts/smobilpay-mock.mjs");
  const { SmobilpayClient } = await import("./smobilpay.server.ts");
  it("ping, cashout, quote, collect, verify; wrong secret is refused", async () => {
    const mock = await startMock({ port: 9188, collectDelayMs: 300 });
    try {
      const c = new SmobilpayClient(mock.url, { token: "mock-public-token", secret: "mock-secret-key" });
      assert.equal((await c.ping()).key, "mock-public-token");
      const [pkg] = await c.cashout("20053");
      assert.match(pkg.payItemId, /MTNMOMO/);
      const q = await c.quote(pkg.payItemId, 1500);
      assert.equal(q.amountLocalCur, 1500);
      const col = await c.collect({ quoteId: q.quoteId, customerPhonenumber: "237677123450", customerEmailaddress: "a@b.cm", serviceNumber: "677123450", trid: "pay_test_1" });
      assert.equal(col.status, "PENDING");
      await assert.rejects(c.collect({ quoteId: q.quoteId, customerPhonenumber: "237677123450", customerEmailaddress: "a@b.cm", serviceNumber: "677123450", trid: "pay_test_2" }), /already used/);
      assert.equal((await c.verify({ trid: "pay_test_1" }))?.status, "SUCCESS");
      assert.equal(await c.verify({ trid: "nope" }), null);
      const bad = new SmobilpayClient(mock.url, { token: "mock-public-token", secret: "WRONG" });
      await assert.rejects(bad.ping(), (e: any) => e.respCode === 4004);
      const slow = new SmobilpayClient(mock.url, { token: "mock-public-token", secret: "mock-secret-key" }, { timeoutMs: 100 });
      const q2 = await slow.quote(pkg.payItemId, 1000);
      await assert.rejects(slow.collect({ quoteId: q2.quoteId, customerPhonenumber: "237677123456", customerEmailaddress: "a@b.cm", serviceNumber: "677123456", trid: "pay_slow" }), (e: any) => e.kind === "timeout");
    } finally { await mock.close(); }
  });
});
