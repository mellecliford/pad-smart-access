// Local preview helper: when no DATABASE_URL is set the server falls back to
// in-process PGlite, whose wasm/data files are not always traced into the
// Vercel function bundle. Copy them next to the bundled module so
// `npm run preview:local` works offline. Not needed on Vercel + Neon.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const src = "node_modules/@electric-sql/pglite/dist";
// Vercel preset bundle and node-server preset bundle (Render / Railway).
const dests = [".vercel/output/functions/__server.func/_libs", ".output/server/_libs"].filter((d) => existsSync(d));
if (!dests.length) { console.error("[copy-pglite] build first: npm run build"); process.exit(1); }
for (const dest of dests) {
  mkdirSync(dest, { recursive: true });
  for (const f of ["pglite.wasm", "pglite.data", "initdb.wasm"]) {
    if (existsSync(join(src, f))) copyFileSync(join(src, f), join(dest, f));
  }
  console.log("[copy-pglite] copied PGlite runtime files to", dest);
}
