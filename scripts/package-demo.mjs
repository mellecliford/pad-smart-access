// Copies the static demo build into demo-site/ with SPA fallbacks for
// Netlify (_redirects), GitHub Pages (404.html) and plain static servers.
import { cpSync, rmSync, copyFileSync, writeFileSync } from "node:fs";
rmSync("demo-site", { recursive: true, force: true });
cpSync(".output/public", "demo-site", { recursive: true });
copyFileSync("demo-site/_shell.html", "demo-site/index.html");
copyFileSync("demo-site/_shell.html", "demo-site/404.html");
writeFileSync("demo-site/_redirects", "/*  /index.html  200\n");
writeFileSync("demo-site/_headers", "/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  Permissions-Policy: camera=(self), geolocation=(), microphone=()\n  X-Frame-Options: SAMEORIGIN\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n");
writeFileSync("demo-site/.nojekyll", "");
console.log("[package-demo] demo-site/ ready");
