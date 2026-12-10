// Browser stand-in for the parts of node:crypto the PAD backend uses, so the
// real server code can run inside the browser for the static demo build.
import { Buffer } from "buffer";
import { sha1 } from "@noble/hashes/legacy.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { hmac } from "@noble/hashes/hmac.js";
import { scrypt } from "@noble/hashes/scrypt.js";
import { gcm } from "@noble/ciphers/aes.js";

const g = globalThis as any;
if (!g.Buffer) g.Buffer = Buffer;

type Data = string | Uint8Array;
const bytes = (d: Data, enc?: string) => (typeof d === "string" ? Buffer.from(d, (enc as BufferEncoding) || "utf8") : Buffer.from(d));
const algo = (name: string) => {
  const n = name.toLowerCase().replace("-", "");
  if (n === "sha1") return sha1; if (n === "sha256") return sha256; if (n === "sha512") return sha512;
  throw new Error("Unsupported hash " + name);
};
function out(b: Uint8Array, enc?: string) { const buf = Buffer.from(b); return enc ? buf.toString(enc as BufferEncoding) : buf; }

export function createHash(name: string) {
  const parts: Buffer[] = [];
  const api = { update(d: Data, enc?: string) { parts.push(bytes(d, enc)); return api; }, digest(enc?: string): any { return out(algo(name)(Buffer.concat(parts)), enc); } };
  return api;
}
export function createHmac(name: string, key: Data) {
  const parts: Buffer[] = [];
  const api = { update(d: Data, enc?: string) { parts.push(bytes(d, enc)); return api; }, digest(enc?: string): any { return out(hmac(algo(name), bytes(key), Buffer.concat(parts)), enc); } };
  return api;
}
export function randomBytes(n: number) { const b = new Uint8Array(n); g.crypto.getRandomValues(b); return Buffer.from(b); }
export function randomInt(a: number, b?: number) {
  const [min, max] = b === undefined ? [0, a] : [a, b];
  const range = max - min; const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / range) * range;
  do g.crypto.getRandomValues(buf); while (buf[0] >= limit);
  return min + (buf[0] % range);
}
const scryptCache = new Map<string, Buffer>();
export function scryptSync(pw: Data, salt: Data, len: number) {
  const k = `${String(pw)}|${String(salt)}|${len}`;
  if (!scryptCache.has(k)) scryptCache.set(k, Buffer.from(scrypt(bytes(pw), bytes(salt), { N: 16384, r: 8, p: 1, dkLen: len })));
  return scryptCache.get(k)!;
}
export function timingSafeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) throw new RangeError("Input buffers must have the same byte length");
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0;
}
export function createCipheriv(_alg: string, key: Uint8Array, iv: Uint8Array) {
  const parts: Buffer[] = []; let tag = Buffer.alloc(0);
  return {
    update(d: Data, enc?: string) { parts.push(bytes(d, enc)); return Buffer.alloc(0); },
    final() { const r = gcm(Buffer.from(key), Buffer.from(iv)).encrypt(Buffer.concat(parts)); tag = Buffer.from(r.slice(r.length - 16)); return Buffer.from(r.slice(0, r.length - 16)); },
    getAuthTag() { return tag; },
  };
}
export function createDecipheriv(_alg: string, key: Uint8Array, iv: Uint8Array) {
  const parts: Buffer[] = []; let tag = Buffer.alloc(16);
  return {
    setAuthTag(t: Uint8Array) { tag = Buffer.from(t); },
    update(d: Data, enc?: string) { parts.push(bytes(d, enc)); return Buffer.alloc(0); },
    final() { return Buffer.from(gcm(Buffer.from(key), Buffer.from(iv)).decrypt(Buffer.concat([...parts, tag]))); },
  };
}
export default { createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual, createCipheriv, createDecipheriv };
