import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function randomBase32(bytes = 20): string {
  return base32Encode(randomBytes(bytes));
}

export function base32Encode(data: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/g, "").toUpperCase().replace(/\s/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function hotp(secret: Buffer, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", secret).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const bin = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return bin.toString().padStart(6, "0");
}

export function totpCode(secretB32: string, now = Date.now()): string {
  const counter = Math.floor(now / 1000 / 30);
  return hotp(base32Decode(secretB32), counter);
}

export function verifyTotp(secretB32: string, token: string, now = Date.now()): boolean {
  const cleaned = token.replace(/\s/g, "");
  if (!/^\d{6}$/.test(cleaned)) return false;
  const secret = base32Decode(secretB32);
  const counter = Math.floor(now / 1000 / 30);
  const given = Buffer.from(cleaned);
  for (const c of [counter - 1, counter, counter + 1]) {
    const expect = Buffer.from(hotp(secret, c));
    if (timingSafeEqual(given, expect)) return true;
  }
  return false;
}

export function otpauthUrl(secret: string, account: string): string {
  const label = encodeURIComponent(`PAD Smart Access:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent("PAD Smart Access")}&digits=6&period=30`;
}

/** Like verifyTotp, but returns the matched time-step so callers can refuse replays. */
export function matchTotp(secretB32: string, token: string, now = Date.now()): number | null {
  const cleaned = token.replace(/\s/g, "");
  if (!/^\d{6}$/.test(cleaned)) return null;
  const secret = base32Decode(secretB32);
  const counter = Math.floor(now / 1000 / 30);
  const given = Buffer.from(cleaned);
  for (const c of [counter - 1, counter, counter + 1]) {
    const expect = Buffer.from(hotp(secret, c));
    if (timingSafeEqual(given, expect)) return c;
  }
  return null;
}
