/**
 * Scanned signature images: magic-byte check, size and dimension limits, and metadata removal.
 * Pure functions (no node: imports) so they can be tested and used on the server.
 */
export const SIGNATURE_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;
export type SignatureMime = (typeof SIGNATURE_MIMES)[number];
export const SIGNATURE_MAX_BYTES = 400_000;
export const SIGNATURE_MAX_SIDE = 3000;
export const SIGNATURE_MIN_SIDE = 16;

const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.slice(o, o + n));

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function checkSide(w: number, h: number) {
  if (w < SIGNATURE_MIN_SIDE || h < SIGNATURE_MIN_SIDE || w > SIGNATURE_MAX_SIDE || h > SIGNATURE_MAX_SIDE) {
    throw new Error(`The signature image must be between ${SIGNATURE_MIN_SIDE} and ${SIGNATURE_MAX_SIDE} pixels on each side.`);
  }
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_KEEP = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);


/** Detect PNG, JPEG or WebP from the first bytes. Phones sometimes leave file.type empty. SVG, GIF and anything else return null. */
export function sniffSignatureMime(bytes: Uint8Array): SignatureMime | null {
  if (bytes.length >= 8 && PNG_SIG.every((v, i) => bytes[i] === v)) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "image/webp";
  return null;
}

/** Animated GIF/WebP/APNG, or an SVG, must not be accepted as a signature. */
export function rejectedSignatureReason(bytes: Uint8Array): "svg" | "animated" | null {
  if (bytes.length >= 5) {
    const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 256)).replace(/^﻿/, "").trimStart().toLowerCase();
    if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "svg";
  }
  if (bytes.length >= 6) {
    const tag = ascii(bytes, 0, 6);
    if (tag === "GIF87a" || tag === "GIF89a") return "animated";
  }
  if (sniffSignatureMime(bytes) === "image/webp") {
    let i = 12;
    while (i + 8 <= bytes.length) {
      const type = ascii(bytes, i, 4);
      const len = bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] << 24);
      if (type === "ANIM" || type === "ANMF") return "animated";
      i += 8 + len + (len % 2);
    }
  }
  if (sniffSignatureMime(bytes) === "image/png") {
    let i = 8;
    while (i + 12 <= bytes.length) {
      const len = u32(bytes, i);
      const type = ascii(bytes, i + 4, 4);
      if (type === "acTL" || type === "fcTL" || type === "fdAT") return "animated";
      if (type === "IEND") break;
      i += 12 + len;
    }
  }
  return null;
}

function cleanPng(bytes: Uint8Array) {
  if (bytes.length < 33 || !PNG_SIG.every((v, i) => bytes[i] === v)) throw new Error("The file is not a valid PNG image.");
  const parts: Uint8Array[] = [bytes.slice(0, 8)];
  let i = 8;
  let width = 0, height = 0, sawEnd = false;
  while (i + 12 <= bytes.length) {
    const len = u32(bytes, i);
    const type = ascii(bytes, i + 4, 4);
    const end = i + 12 + len;
    if (end > bytes.length) throw new Error("The PNG image is damaged.");
    if (type === "IHDR") { width = u32(bytes, i + 8); height = u32(bytes, i + 12); }
    if (type === "acTL" || type === "fcTL" || type === "fdAT") throw new Error("Animated PNG images are not accepted.");
    if (PNG_KEEP.has(type)) parts.push(bytes.slice(i, end));
    i = end;
    if (type === "IEND") { sawEnd = true; break; }
  }
  if (!sawEnd || !width) throw new Error("The PNG image is damaged.");
  checkSide(width, height);
  return join(parts);
}

function cleanJpeg(bytes: Uint8Array) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("The file is not a valid JPEG image.");
  const parts: Uint8Array[] = [bytes.slice(0, 2)];
  let i = 2;
  let width = 0, height = 0;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) throw new Error("The JPEG image is damaged.");
    const marker = bytes[i + 1];
    if (marker === 0xff) { i += 1; continue; }
    if (marker === 0xda) { parts.push(bytes.slice(i)); break; }
    const size = (bytes[i + 2] << 8) | bytes[i + 3];
    if (size < 2 || i + 2 + size > bytes.length) throw new Error("The JPEG image is damaged.");
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      height = (bytes[i + 5] << 8) | bytes[i + 6];
      width = (bytes[i + 7] << 8) | bytes[i + 8];
    }
    // Keep JFIF (E0) and the ICC profile (E2); drop EXIF/XMP (E1), Photoshop (ED), other APPn and comments.
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const keep = !(marker === 0xfe || (isApp && marker !== 0xe0 && marker !== 0xe2));
    if (keep) parts.push(bytes.slice(i, i + 2 + size));
    i += 2 + size;
  }
  if (!width) throw new Error("The JPEG image is damaged.");
  checkSide(width, height);
  return join(parts);
}

function cleanWebp(bytes: Uint8Array) {
  if (bytes.length < 20 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") throw new Error("The file is not a valid WebP image.");
  const chunks: Uint8Array[] = [];
  let i = 12;
  let width = 0, height = 0;
  while (i + 8 <= bytes.length) {
    const type = ascii(bytes, i, 4);
    const len = bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] * 16777216);
    const end = i + 8 + len + (len % 2);
    if (i + 8 + len > bytes.length) throw new Error("The WebP image is damaged.");
    if (type === "ANIM" || type === "ANMF") throw new Error("Animated WebP images are not accepted.");
    if (type === "VP8X") {
      width = 1 + (bytes[i + 12] | (bytes[i + 13] << 8) | (bytes[i + 14] << 16));
      height = 1 + (bytes[i + 15] | (bytes[i + 16] << 8) | (bytes[i + 17] << 16));
    }
    if (type === "VP8L" && !width) {
      const b = bytes.slice(i + 9, i + 13);
      width = 1 + (b[0] | ((b[1] & 0x3f) << 8));
      height = 1 + (((b[1] & 0xc0) >> 6) | (b[2] << 2) | ((b[3] & 0x0f) << 10));
    }
    if (type === "VP8 " && !width) {
      width = (bytes[i + 14] | (bytes[i + 15] << 8)) & 0x3fff;
      height = (bytes[i + 16] | (bytes[i + 17] << 8)) & 0x3fff;
    }
    if (type !== "EXIF" && type !== "XMP " && type !== "ICCP") {
      const chunk = bytes.slice(i, Math.min(end, bytes.length));
      if (type === "VP8X") chunk[8] = chunk[8] & ~(0x20 | 0x08 | 0x04); // drop ICC, EXIF and XMP flags
      chunks.push(chunk);
    }
    i = end;
  }
  if (!width) throw new Error("The WebP image is damaged.");
  checkSide(width, height);
  const body = join(chunks);
  const out = new Uint8Array(12 + body.length);
  out.set(bytes.slice(0, 4), 0);
  const size = 4 + body.length;
  out[4] = size & 0xff; out[5] = (size >> 8) & 0xff; out[6] = (size >> 16) & 0xff; out[7] = (size >>> 24) & 0xff;
  out.set(bytes.slice(8, 12), 8);
  out.set(body, 12);
  return out;
}

/** Throws a user-readable error if the file is not an acceptable signature image; returns the cleaned bytes. */
export function sanitizeSignatureImage(bytes: Uint8Array, mime: string): Uint8Array {
  if (!(SIGNATURE_MIMES as readonly string[]).includes(mime)) throw new Error("Use a PNG, JPEG or WebP image.");
  if (bytes.length < 32) throw new Error("The signature image is empty.");
  if (bytes.length > SIGNATURE_MAX_BYTES) throw new Error(`The signature image must be under ${Math.round(SIGNATURE_MAX_BYTES / 1000)} KB.`);
  if (mime === "image/png") return cleanPng(bytes);
  if (mime === "image/jpeg") return cleanJpeg(bytes);
  return cleanWebp(bytes);
}
