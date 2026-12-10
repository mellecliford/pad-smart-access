import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeSignatureImage } from "./signature-image.ts";

function crc(): Uint8Array { return new Uint8Array(4); }
function pngChunk(type: string, data: number[]): number[] {
  const len = data.length;
  return [(len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...[...type].map((c) => c.charCodeAt(0)), ...data, ...crc()];
}
function png(w: number, h: number, extra: number[][] = []): Uint8Array {
  const ihdr = [(w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255, (h >>> 24) & 255, (h >>> 16) & 255, (h >>> 8) & 255, h & 255, 8, 6, 0, 0, 0];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...pngChunk("IHDR", ihdr), ...extra.flat(), ...pngChunk("IDAT", [1, 2, 3, 4, 5, 6, 7, 8]), ...pngChunk("IEND", [])]);
}
const text = (s: string) => pngChunk("tEXt", [...s].map((c) => c.charCodeAt(0)));
const has = (b: Uint8Array, s: string) => Buffer.from(b).includes(Buffer.from(s));

test("PNG: ancillary metadata chunks are removed, image data is kept", () => {
  const out = sanitizeSignatureImage(png(300, 100, [text("Author\0Somebody"), pngChunk("eXIf", [1, 2, 3])]), "image/png");
  assert.equal(has(out, "tEXt"), false);
  assert.equal(has(out, "eXIf"), false);
  assert.equal(has(out, "Somebody"), false);
  assert.equal(has(out, "IDAT"), true);
  assert.equal(has(out, "IEND"), true);
});

test("JPEG: EXIF and comment segments are removed", () => {
  const sof = [0xff, 0xc0, 0, 11, 8, 0, 100, 1, 44, 1, 1, 0x11, 0];
  const exif = [0xff, 0xe1, 0, 8, 0x45, 0x78, 0x69, 0x66, 0, 0];
  const com = [0xff, 0xfe, 0, 6, 0x68, 0x69, 0x21, 0x21];
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, ...exif, ...com, ...sof, 0xff, 0xda, 0, 4, 1, 1, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 0xff, 0xd9]);
  const out = sanitizeSignatureImage(jpg, "image/jpeg");
  assert.equal(has(out, "Exif"), false);
  assert.equal(has(out, "hi!!"), false);
  assert.equal(out[0], 0xff);
  assert.equal(out[1], 0xd8);
});

test("rejects wrong type, wrong magic bytes, huge dimensions and oversize files", () => {
  assert.throws(() => sanitizeSignatureImage(png(300, 100), "image/gif"));
  assert.throws(() => sanitizeSignatureImage(png(300, 100), "image/jpeg"));
  assert.throws(() => sanitizeSignatureImage(new Uint8Array(64).fill(7), "image/png"));
  assert.throws(() => sanitizeSignatureImage(png(9000, 100), "image/png"), /pixels/);
  assert.throws(() => sanitizeSignatureImage(new Uint8Array(500_000), "image/png"), /under/);
});

test("WebP: EXIF chunk is removed and the RIFF size is rewritten", () => {
  const le = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  const chunk = (t: string, d: number[]) => [...[...t].map((c) => c.charCodeAt(0)), ...le(d.length), ...d, ...(d.length % 2 ? [0] : [])];
  const vp8x = chunk("VP8X", [0x08, 0, 0, 0, ...le(299).slice(0, 3), ...le(99).slice(0, 3)]);
  const exif = chunk("EXIF", [1, 2, 3, 4, 5, 6]);
  const data = chunk("VP8L", [0x2f, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const body = [...[..."WEBP"].map((c) => c.charCodeAt(0)), ...vp8x, ...exif, ...data];
  const file = new Uint8Array([...[..."RIFF"].map((c) => c.charCodeAt(0)), ...le(body.length), ...body]);
  const out = sanitizeSignatureImage(file, "image/webp");
  assert.equal(has(out, "EXIF"), false);
  assert.equal(out[4] | (out[5] << 8) | (out[6] << 16), out.length - 8);
  assert.equal(out[20] & 0x08, 0);
});

import { rejectedSignatureReason, sniffSignatureMime } from "./signature-image.ts";

test("sniffSignatureMime reads PNG, JPEG and WebP from magic bytes, and rejects SVG and GIF", () => {
  assert.equal(sniffSignatureMime(png(40, 40)), "image/png");
  assert.equal(sniffSignatureMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4])), "image/jpeg");
  const webp = new Uint8Array([...[..."RIFF"].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...[..."WEBP"].map((c) => c.charCodeAt(0))]);
  assert.equal(sniffSignatureMime(webp), "image/webp");
  assert.equal(sniffSignatureMime(new Uint8Array(8)), null);
  const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
  assert.equal(sniffSignatureMime(svg), null);
  assert.equal(rejectedSignatureReason(svg), "svg");
  const xmlSvg = new TextEncoder().encode("<?xml version='1.0'?><svg xmlns='http://www.w3.org/2000/svg'></svg>");
  assert.equal(rejectedSignatureReason(xmlSvg), "svg");
  const gif = new Uint8Array([...[..."GIF89a"].map((c) => c.charCodeAt(0)), 1, 2, 3, 4]);
  assert.equal(sniffSignatureMime(gif), null);
  assert.equal(rejectedSignatureReason(gif), "animated");
});

test("rejects animated WebP and APNG", () => {
  const le = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  const chunk = (t: string, d: number[]) => [...[...t].map((c) => c.charCodeAt(0)), ...le(d.length), ...d, ...(d.length % 2 ? [0] : [])];
  const anim = chunk("ANIM", [0, 0, 0, 0, 0, 0]);
  const body = [...[..."WEBP"].map((c) => c.charCodeAt(0)), ...anim];
  const file = new Uint8Array([...[..."RIFF"].map((c) => c.charCodeAt(0)), ...le(body.length), ...body]);
  assert.equal(sniffSignatureMime(file), "image/webp");
  assert.equal(rejectedSignatureReason(file), "animated");
  const apng = png(40, 40, [pngChunk("acTL", [0, 0, 0, 2, 0, 0, 0, 0])]);
  assert.equal(rejectedSignatureReason(apng), "animated");
  assert.throws(() => sanitizeSignatureImage(apng, "image/png"), /Animated/);
});
