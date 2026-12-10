import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { STAFF_ROOTS, isStaffRoot } from "./staff-desk.ts";

/** Public (and reserved) first segments that must never be a staff prefix. */
export const RESERVED_SLUGS = new Set([
  "admin", "login", "checkpoint", "counter", "supervisor", "company", "security",
  "account", "access", "buy", "conditions", "contact", "eve", "help", "how", "legal",
  "manual", "recover", "retrieve", "tariffs", "ticket", "tickets", "verify", "api",
  "assets", "brand", "auth", "src", "node_modules", "favicon", "robots", "sitemap",
  "manifest", "sw", "health", "status", "payments", "refunds", "invoice", "invoices",
  "static", "public", "staff", "desk", "dashboard", "signup", "register", "users",
  "user", "__grok", "__app-env", "og",
]);

const als = new AsyncLocalStorage<string>();
(globalThis as { __padStaffDeskAls?: AsyncLocalStorage<string> }).__padStaffDeskAls = als;

export function runWithStaffPrefix<T>(prefix: string, fn: () => T): T {
  return als.run(prefix, fn);
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{11,47}$/;

export function isValidStaffSlug(s: string): boolean {
  return SLUG_RE.test(s) && !RESERVED_SLUGS.has(s) && !s.startsWith("api") && !s.includes("--");
}

function persistDir(): string {
  return (
    process.env.PGLITE_DATA_DIR?.trim() ||
    process.env.PAD_STATE_DIR?.trim() ||
    join(process.cwd(), ".pad-state")
  );
}

function persistFile(): string {
  return join(persistDir(), ".staff-path");
}

let cached: string | undefined;

export function staffPath(): string {
  if (cached) return cached;
  const env = process.env.PAD_STAFF_PATH?.trim().toLowerCase();
  if (env) {
    if (!isValidStaffSlug(env)) {
      throw new Error(
        "PAD_STAFF_PATH must be 12–48 characters (lowercase letters, digits, hyphen), and must not be a public path (admin, login, buy, account, …).",
      );
    }
    cached = env;
    return env;
  }
  const file = persistFile();
  try {
    const existing = readFileSync(file, "utf8").trim().toLowerCase();
    if (isValidStaffSlug(existing)) {
      cached = existing;
      return existing;
    }
  } catch {
    /* none yet */
  }
  const slug = `d${randomBytes(10).toString("hex")}`; // 21 chars, unguessable
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, slug + "\n", { mode: 0o600 });
  } catch (err) {
    console.error("[pad] Could not persist the generated staff path to", file, err);
  }
  console.info(`[pad] Staff desk address (set PAD_STAFF_PATH to keep it stable across deploys): /${slug}/login`);
  cached = slug;
  return slug;
}

export function equalStaffSlug(got: string, expected: string): boolean {
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

export type StaffUrlKind = "public" | "staff" | "block";

export function classifyStaffUrl(pathname: string): { kind: StaffUrlKind; rest?: string; prefix?: string } {
  const path = (pathname.split("?")[0] || "/").replace(/\/+$/, "") || "/";
  const parts = path.split("/").filter(Boolean);
  const secret = staffPath();

  // Unprefixed historic staff URLs — 404, no hint.
  if (parts.length >= 1 && isStaffRoot(parts[0])) return { kind: "block" };

  if (parts.length >= 1 && equalStaffSlug(parts[0], secret)) {
    const restParts = parts.slice(1);
    if (restParts.length >= 1 && isStaffRoot(restParts[0])) {
      return { kind: "staff", rest: "/" + restParts.join("/"), prefix: `/${secret}` };
    }
    // /{secret} alone or /{secret}/buy — same 404 as an unknown page (no oracle).
    return { kind: "block" };
  }
  return { kind: "public" };
}

/** Parse a comma-separated IPv4 list or CIDR (e.g. 10.0.0.0/8,41.202.1.2). */
export function ipAllowed(ip: string, allowlist: string): boolean {
  const rules = allowlist.split(",").map((s) => s.trim()).filter(Boolean);
  if (!rules.length) return true;
  const raw = ip.replace(/^::ffff:/, "").split("%")[0];
  if (raw === "127.0.0.1" || raw === "::1" || raw === "local") {
    // Loopback is allowed when the list is set only if it is named, so a
    // misconfigured allowlist cannot be bypassed from the server itself in
    // production probes. Tests can include 127.0.0.1.
    if (!rules.some((r) => r === "127.0.0.1" || r === "::1" || r === "local")) {
      // still allow if any rule matches
    }
  }
  return rules.some((rule) => matchIp(raw, rule));
}

function ipToInt(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function matchIp(ip: string, rule: string): boolean {
  if (rule === ip) return true;
  const cidr = /^(.+)\/(\d{1,2})$/.exec(rule);
  if (!cidr) return false;
  const base = ipToInt(cidr[1]);
  const addr = ipToInt(ip);
  const bits = Number(cidr[2]);
  if (base == null || addr == null || bits < 0 || bits > 32) return false;
  if (bits === 0) return true;
  const mask = bits === 32 ? 0xffffffff : (~((1 << (32 - bits)) - 1)) >>> 0;
  return (base & mask) === (addr & mask);
}

export function staffAllowlist(): string | undefined {
  const v = process.env.PAD_STAFF_IP_ALLOWLIST?.trim();
  return v || undefined;
}

export function clientIpFromHeaders(headers: Headers | { get?: (k: string) => string | null | undefined }): string {
  const get = (k: string) => {
    if (typeof (headers as Headers).get === "function") return (headers as Headers).get(k);
    return null;
  };
  const fwd = get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || get("x-real-ip") || get("cf-connecting-ip") || "local";
}

export { als as staffDeskAls, STAFF_ROOTS };
void existsSync;
