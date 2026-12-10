import { createHash } from "node:crypto";
import { getSql } from "@/lib/db";

const FAIL_MAX = 5;
const WINDOW_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;

type Hit = { n: number; t: number; lockedUntil?: number };
const store = (globalThis as { __padLoginHits?: Map<string, Hit> }).__padLoginHits ??= new Map();

function key(ip: string, identifier: string) {
  const id = String(identifier ?? "").trim().toLowerCase();
  const hash = createHash("sha256").update(id).digest("hex").slice(0, 16);
  return { ip: `login-ip:${ip}`, id: `login-id:${hash}`, raw: id };
}

export function loginGuardStatus(ip: string, identifier: string): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const k = key(ip, identifier);
  for (const bucket of [k.ip, k.id]) {
    const hit = store.get(bucket);
    if (hit?.lockedUntil && hit.lockedUntil > now) {
      return { ok: false, retryAfterSec: Math.ceil((hit.lockedUntil - now) / 1000) };
    }
  }
  return { ok: true };
}

export function recordLoginFailure(ip: string, identifier: string): { locked: boolean; retryAfterSec: number } {
  const now = Date.now();
  const k = key(ip, identifier);
  let locked = false;
  let retryAfterSec = 0;
  for (const bucket of [k.ip, k.id]) {
    const cur = store.get(bucket);
    if (!cur || now - cur.t > WINDOW_MS) {
      store.set(bucket, { n: 1, t: now });
      continue;
    }
    cur.n += 1;
    if (cur.n > FAIL_MAX) {
      cur.lockedUntil = now + LOCK_MS;
      locked = true;
      retryAfterSec = Math.max(retryAfterSec, Math.ceil(LOCK_MS / 1000));
    }
  }
  return { locked, retryAfterSec };
}

export function recordLoginSuccess(ip: string, identifier: string) {
  const k = key(ip, identifier);
  store.delete(k.id);
}

export async function auditLogin(kind: "ok" | "failed" | "lockout" | "signup", ip: string, identifier: string, detail: Record<string, unknown> = {}) {
  try {
    const sql = await getSql();
    const idHash = createHash("sha256").update(String(identifier ?? "").trim().toLowerCase()).digest("hex").slice(0, 16);
    await sql`insert into audit_logs (actor, action, record_ref, outcome, detail) values (
      ${"auth:" + ip}, ${"auth.login_" + kind}, ${idHash}, ${kind}, ${JSON.stringify({ ip, ...detail })}::jsonb
    )`;
  } catch {
    /* audit is best-effort — never block sign-in on a log failure */
  }
}
