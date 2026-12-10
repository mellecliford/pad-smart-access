// @ts-nocheck
// Local Smobilpay S3P v2 mock for tests and end-to-end checks. NOT a real provider.
// It verifies the S3P HMAC-SHA1 signature, nonce reuse and timestamp age exactly as
// documented, then plays a scenario chosen by the LAST DIGIT of the wallet number:
//   0 success · 1 customer rejected (703202) · 2 no confirmation (703201) · 3 stays pending
//   4 insufficient funds (703108) · 5 pending then success · 6 slow collect (timeout) but paid
//   7 paid with a different amount · 8 success then reversed · other digits: success
// Usage: node scripts/smobilpay-mock.mjs [port]   (env MOCK_TOKEN, MOCK_SECRET, MOCK_COLLECT_DELAY_MS)
import http from "node:http";
import { createHmac, randomUUID } from "node:crypto";

export function startMock({ port = 9099, token = "mock-public-token", secret = "mock-secret-key", collectDelayMs = 25000 } = {}) {
  const nonces = new Set();
  const quotes = new Map();
  const txs = new Map(); // ptn -> tx
  const calls = [];
  const enc = (v) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const send = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const err = (res, code, respCode, devMsg) => send(res, code, { devMsg, usrMsg: devMsg, respCode, link: "https://support.maviance.com/" });
  function checkAuth(req, url, params) {
    const h = String(req.headers.authorization ?? "");
    if (!h) return [4001, "Authorization header missing"];
    if (!h.startsWith("s3pAuth,")) return [4000, "Authorization header invalid"];
    const a = Object.fromEntries([...h.matchAll(/(s3pAuth_[a-z_]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    if (a.s3pAuth_token !== token) return [4009, "Access token invalid"];
    if (Math.abs(Date.now() / 1000 - Number(a.s3pAuth_timestamp)) > 300) return [4002, "Timestamp too old"];
    if (nonces.has(a.s3pAuth_nonce)) return [4003, "Nonce already used"];
    const all = { ...params, s3pAuth_nonce: a.s3pAuth_nonce, s3pAuth_signature_method: a.s3pAuth_signature_method, s3pAuth_timestamp: a.s3pAuth_timestamp, s3pAuth_token: a.s3pAuth_token };
    const keys = Object.keys(all).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
    const base = `${req.method}&${enc(url)}&${enc(keys.map((k) => `${k}=${String(all[k]).trim()}`).join("&"))}`;
    const sig = createHmac("sha1", secret).update(base).digest("base64");
    if (sig !== a.s3pAuth_signature) return [4004, "Signature invalid"];
    nonces.add(a.s3pAuth_nonce);
    return null;
  }
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, `http://${req.headers.host}`);
    if (u.pathname === "/__mock/state") return send(res, 200, { calls, txs: [...txs.values()] });
    if (u.pathname === "/__mock/reset" && (req.method === "POST" || req.method === "GET")) {
      nonces.clear(); quotes.clear(); txs.clear(); calls.length = 0;
      return send(res, 200, { ok: true });
    }
    let raw = ""; for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    const query = Object.fromEntries(u.searchParams);
    const fqdn = `http://${req.headers.host}${u.pathname}`;
    const bad = checkAuth(req, fqdn, req.method === "GET" ? query : body);
    calls.push({ method: req.method, path: u.pathname, ok: !bad, query, body });
    if (bad) return err(res, 400, bad[0], bad[1]);
    const path = u.pathname.replace(/^\/v2/, "");
    if (path === "/ping") return send(res, 200, { time: new Date().toISOString(), version: "3.0.5", nonce: "n", key: token });
    if (path === "/cashout") {
      const id = String(query.serviceid);
      const merchant = id === "20053" ? "MTNMOMO" : id === "30053" ? "CMORANGEOM" : "UNKNOWN";
      return send(res, 200, [{ serviceid: Number(id), merchant, payItemId: `S-112-951-${merchant}-${id}-MOCK-1`, amountType: "CUSTOM", localCur: "XAF", name: `${merchant} cash-out` }]);
    }
    if (path === "/quotestd") {
      const q = { quoteId: randomUUID(), expiresAt: new Date(Date.now() + 120e3).toISOString(), payItemId: body.payItemId, amountLocalCur: Number(body.amount), priceLocalCur: Number(body.amount), priceSystemCur: Number(body.amount), localCur: "XAF", systemCur: "XAF" };
      quotes.set(q.quoteId, { ...q, used: false });
      return send(res, 200, q);
    }
    if (path === "/collectstd") {
      const q = quotes.get(body.quoteId);
      if (!q) return err(res, 400, 40602, "Quote not found");
      if (q.used) return err(res, 400, 40603, "Quote already used");
      q.used = true;
      const digit = String(body.serviceNumber ?? "").slice(-1);
      const ptn = `99999${Date.now()}${Math.floor(Math.random() * 1e6)}`;
      const tx = { ptn, trid: body.trid, scenario: digit, amount: q.amountLocalCur, payItemId: q.payItemId, verifies: 0, status: "PENDING", errorCode: null };
      txs.set(ptn, tx);
      if (digit === "6") await new Promise((r) => setTimeout(r, collectDelayMs));
      return send(res, 200, { ptn, timestamp: new Date().toISOString(), agentBalance: 0, receiptNumber: "R" + ptn.slice(-8), veriCode: "abc", priceLocalCur: q.priceLocalCur, priceSystemCur: q.priceLocalCur, localCur: "XAF", systemCur: "XAF", trid: body.trid, pin: null, status: "PENDING", payItemDescr: null, payItemId: q.payItemId });
    }
    if (path === "/verifytx") {
      const tx = query.ptn ? txs.get(query.ptn) : [...txs.values()].find((t) => t.trid === query.trid);
      if (!tx) return send(res, 200, []);
      tx.verifies += 1;
      const s = tx.scenario;
      let price = tx.amount;
      if (s === "1") { tx.status = "ERRORED"; tx.errorCode = 703202; }
      else if (s === "2") { tx.status = "ERRORED"; tx.errorCode = 703201; }
      else if (s === "3") tx.status = "PENDING";
      else if (s === "4") { tx.status = "ERRORED"; tx.errorCode = 703108; }
      else if (s === "5") tx.status = tx.verifies >= 2 ? "SUCCESS" : "PENDING";
      else if (s === "7") { tx.status = "SUCCESS"; price = tx.amount - 100; }
      else if (s === "8") tx.status = tx.verifies >= 2 ? "REVERSED" : "SUCCESS";
      else tx.status = "SUCCESS";
      return send(res, 200, [{ ptn: tx.ptn, serviceid: "20053", merchant: "MTNMOMO", timestamp: new Date().toISOString(), receiptNumber: "R1", veriCode: "abc", clearingDate: null, trid: tx.trid, priceLocalCur: price, priceSystemCur: price, localCur: "XAF", systemCur: "XAF", pin: null, status: tx.status, payItemId: tx.payItemId, payItemDescr: null, errorCode: tx.errorCode }]);
    }
    return err(res, 404, 4040, "Unknown endpoint");
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, calls, txs, url: `http://127.0.0.1:${port}/v2`, close: () => new Promise((r) => server.close(r)) })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] || 9099);
  startMock({ port, token: process.env.MOCK_TOKEN || "mock-public-token", secret: process.env.MOCK_SECRET || "mock-secret-key", collectDelayMs: Number(process.env.MOCK_COLLECT_DELAY_MS || 25000) })
    .then((m) => console.log(`[smobilpay-mock] listening on ${m.url}`));
}
