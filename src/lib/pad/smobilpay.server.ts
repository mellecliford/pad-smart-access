/**
 * Smobilpay (Maviance) S3P API v2 client.
 *
 * Docs: https://apidocs.smobilpay.com/s3papi/
 *  - Authentication (S3P Authorization Standard, HMAC-SHA1):
 *    https://apidocs.smobilpay.com/s3papi/Authentication.1578338286.html
 *  - Payment flow (quotestd -> collectstd -> verifytx):
 *    https://apidocs.smobilpay.com/s3papi/S3P-API-Concepts.1578338258.html
 *  - Error codes: https://apidocs.smobilpay.com/s3papi/Error-Codes-&-Server-Responses.1578338301.html
 *
 * Server-only. The access secret never leaves this module.
 */
import { createHmac, randomBytes } from "node:crypto";

export type S3PCredentials = { token: string; secret: string };
export type S3PStatus = "PENDING" | "SUCCESS" | "ERRORED" | "REVERSED";

/** RFC 3986 percent-encoding (stricter than encodeURIComponent). */
export function rfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Flatten request parameters to the strings that are signed (null/undefined are not sent, so not signed). */
export function signableParams(params: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    out[k] = (typeof v === "object" ? JSON.stringify(v) : String(v)).trim();
  }
  return out;
}

/** Base string: METHOD&enc(url without query)&enc(sorted k=v joined by &). Sorting is by ASCII (uppercase first). */
export function s3pBaseString(method: string, url: string, params: Record<string, string>): string {
  const keys = Object.keys(params).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const paramString = keys.map((k) => `${k}=${params[k]}`).join("&");
  return `${method.toUpperCase()}&${rfc3986(url.split("?")[0])}&${rfc3986(paramString)}`;
}

export function s3pSignature(baseString: string, secret: string): string {
  return createHmac("sha1", secret).update(baseString).digest("base64");
}

/** Build the `Authorization: s3pAuth,...` header for one request. */
export function s3pAuthorization(input: {
  method: string;
  url: string;
  params: Record<string, unknown>;
  creds: S3PCredentials;
  nonce?: string;
  timestamp?: number;
}): string {
  const nonce = input.nonce ?? `${Date.now()}${randomBytes(8).toString("hex")}`;
  const timestamp = String(input.timestamp ?? Math.floor(Date.now() / 1000));
  const auth = {
    s3pAuth_nonce: nonce,
    s3pAuth_signature_method: "HMAC-SHA1",
    s3pAuth_timestamp: timestamp,
    s3pAuth_token: input.creds.token,
  };
  const signature = s3pSignature(
    s3pBaseString(input.method, input.url, { ...signableParams(input.params), ...auth }),
    input.creds.secret,
  );
  return `s3pAuth,s3pAuth_nonce="${nonce}",s3pAuth_signature="${signature}",s3pAuth_signature_method="HMAC-SHA1",s3pAuth_timestamp="${timestamp}",s3pAuth_token="${input.creds.token}"`;
}

export class SmobilpayError extends Error {
  readonly kind: "http" | "timeout" | "network" | "invalid_response";
  readonly httpStatus: number | null;
  readonly respCode: number | null;
  readonly userMessage: string | null;
  constructor(message: string, kind: SmobilpayError["kind"], httpStatus: number | null = null, respCode: number | null = null, userMessage: string | null = null) {
    super(message);
    this.kind = kind; this.httpStatus = httpStatus; this.respCode = respCode; this.userMessage = userMessage;
  }
}

/** Only https, except loopback (local mock server / tests). Prevents credentials being sent in clear or to odd hosts. */
export function assertSafeBaseUrl(raw: string): string {
  let u: URL;
  try { u = new URL(raw); } catch { throw new SmobilpayError("Smobilpay base URL is not a valid URL.", "network"); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol !== "https:" && !(loopback && u.protocol === "http:")) throw new SmobilpayError("Smobilpay base URL must use https.", "network");
  if (u.username || u.password || u.search || u.hash) throw new SmobilpayError("Smobilpay base URL must not contain credentials, query or fragment.", "network");
  return u.toString().replace(/\/$/, "");
}

export type QuoteResult = { quoteId: string; expiresAt?: string; payItemId: string; amountLocalCur: number; priceLocalCur: number; priceSystemCur?: number; localCur?: string };
export type CollectResult = { ptn: string; status: S3PStatus; timestamp?: string; trid?: string; priceLocalCur?: number; receiptNumber?: string };
export type TxStatus = { ptn: string; status: S3PStatus; trid?: string; priceLocalCur?: number; errorCode?: number | null; timestamp?: string; payItemId?: string };

export class SmobilpayClient {
  readonly baseUrl: string;
  private readonly creds: S3PCredentials;
  private readonly opts: { timeoutMs?: number; fetchImpl?: typeof fetch; apiVersion?: string };
  constructor(baseUrl: string, creds: S3PCredentials, opts: { timeoutMs?: number; fetchImpl?: typeof fetch; apiVersion?: string } = {}) {
    this.creds = creds; this.opts = opts;
    this.baseUrl = assertSafeBaseUrl(baseUrl);
    if (!creds.token || !creds.secret) throw new SmobilpayError("Smobilpay credentials are missing.", "http");
  }

  private async request<T>(method: "GET" | "POST", path: string, params: Record<string, unknown> = {}): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const clean = signableParams(params);
    const qs = method === "GET" && Object.keys(clean).length ? `?${Object.entries(clean).map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`).join("&")}` : "";
    const headers: Record<string, string> = {
      Authorization: s3pAuthorization({ method, url, params: clean, creds: this.creds }),
      Accept: "application/json",
      "x-api-version": this.opts.apiVersion ?? "3.0.0",
    };
    let body: string | undefined;
    if (method === "POST") {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(clean);
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.opts.timeoutMs ?? 20_000);
    let res: Response;
    try {
      res = await (this.opts.fetchImpl ?? fetch)(url + qs, { method, headers, body, signal: ctl.signal, redirect: "error" });
    } catch (err) {
      if ((err as Error)?.name === "AbortError") throw new SmobilpayError(`Smobilpay ${path} timed out.`, "timeout");
      throw new SmobilpayError(`Smobilpay ${path} unreachable: ${(err as Error)?.message ?? err}`, "network");
    } finally {
      clearTimeout(timer);
    }
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
    if (!res.ok) {
      throw new SmobilpayError(
        String(json?.devMsg ?? `HTTP ${res.status} from Smobilpay ${path}`).slice(0, 300),
        "http",
        res.status,
        json?.respCode == null ? null : Number(json.respCode),
        json?.usrMsg == null ? null : String(json.usrMsg).slice(0, 200),
      );
    }
    if (json === null) throw new SmobilpayError(`Smobilpay ${path} returned no JSON.`, "invalid_response", res.status);
    return json as T;
  }

  ping() { return this.request<{ time: string; version: string; nonce: string; key: string }>("GET", "/ping"); }

  /** Cash-out (wallet debit) packages for a service, e.g. MTN MoMo or Orange Money. */
  async cashout(serviceId: string) {
    const rows = await this.request<any>("GET", "/cashout", { serviceid: serviceId });
    return (Array.isArray(rows) ? rows : [rows]).map((r: any) => ({ payItemId: String(r.payItemId), serviceid: String(r.serviceid), merchant: String(r.merchant ?? ""), name: String(r.name ?? ""), amountType: String(r.amountType ?? "") }));
  }

  async quote(payItemId: string, amount: number): Promise<QuoteResult> {
    const q = await this.request<any>("POST", "/quotestd", { payItemId, amount: Math.round(amount) });
    if (!q?.quoteId) throw new SmobilpayError("Quote response without quoteId.", "invalid_response");
    return { quoteId: String(q.quoteId), expiresAt: q.expiresAt, payItemId: String(q.payItemId ?? payItemId), amountLocalCur: Number(q.amountLocalCur), priceLocalCur: Number(q.priceLocalCur), priceSystemCur: q.priceSystemCur == null ? undefined : Number(q.priceSystemCur), localCur: q.localCur };
  }

  async collect(input: { quoteId: string; customerPhonenumber: string; customerEmailaddress: string; serviceNumber: string; trid: string; customerName?: string; tag?: string; callbackUrl?: string }): Promise<CollectResult> {
    const c = await this.request<any>("POST", "/collectstd", input);
    if (!c?.ptn) throw new SmobilpayError("Collection response without ptn.", "invalid_response");
    return { ptn: String(c.ptn), status: normStatus(c.status), timestamp: c.timestamp, trid: c.trid == null ? undefined : String(c.trid), priceLocalCur: c.priceLocalCur == null ? undefined : Number(c.priceLocalCur), receiptNumber: c.receiptNumber };
  }

  /** GET /verifytx by PTN or by our own transaction id (trid). Returns null when Smobilpay knows no such payment. */
  async verify(by: { ptn?: string; trid?: string }): Promise<TxStatus | null> {
    const r = await this.request<any>("GET", "/verifytx", by.ptn ? { ptn: by.ptn } : { trid: by.trid });
    const row = Array.isArray(r) ? r[0] : r;
    if (!row?.ptn) return null;
    return { ptn: String(row.ptn), status: normStatus(row.status), trid: row.trid == null ? undefined : String(row.trid), priceLocalCur: row.priceLocalCur == null ? undefined : Number(row.priceLocalCur), errorCode: row.errorCode == null ? null : Number(row.errorCode), timestamp: row.timestamp, payItemId: row.payItemId };
  }
}

function normStatus(s: unknown): S3PStatus {
  const v = String(s ?? "PENDING").toUpperCase();
  return v === "SUCCESS" || v === "ERRORED" || v === "REVERSED" ? v : "PENDING";
}

/** Payment error codes from the S3P docs that mean "no money was taken". */
export function describeErrorCode(code: number | null | undefined): { reason: string; status: "failed" | "cancelled" | "expired" } {
  switch (code) {
    case 703202: return { reason: "customer_rejected", status: "cancelled" };
    case 703201: return { reason: "customer_did_not_confirm", status: "expired" };
    case 703108: return { reason: "insufficient_balance", status: "failed" };
    case 703111: case 703112: return { reason: "wallet_limit_reached", status: "failed" };
    default: return { reason: code ? `provider_error_${code}` : "provider_error", status: "failed" };
  }
}

/** Cameroon wallet number: last 9 digits; international form adds 237. */
export function cmPhone(phone: string): { local: string; intl: string } {
  const digits = String(phone).replace(/\D/g, "");
  const local = digits.slice(-9);
  return { local, intl: `237${local}` };
}
