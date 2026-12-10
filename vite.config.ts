import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
// @ts-expect-error JS plugin alongside the TS vite config
import { grokPwaPlugin } from "./scripts/grok-pwa-plugin.mjs";
// @ts-expect-error JS plugin alongside the TS vite config
import { appEnvPlugin } from "./scripts/app-env-plugin.mjs";
import { isMigrationFile } from "./scripts/migration-plan.mjs";

/** The files `src/lib/db.ts` globs — same directory, same non-recursive scope. */
function hasGlobbedMigrations(root: string): boolean {
  try {
    return readdirSync(join(root, "migrations")).some(isMigrationFile);
  } catch {
    return false;
  }
}

/**
 * Finish PGLite bootstrap during dev-server setup (before traffic). Vite awaits
 * async `configureServer` hooks. Production: `src/lib/db` kicks `ensureDbReady`
 * on import.
 *
 * Vite awaiting the hook puts this on time-to-first-render, so an app with no
 * migrations — no schema to apply — skips it entirely rather than paying for a
 * PGLite instance it never queries.
 */
function pgliteBootstrapPlugin(): Plugin {
  return {
    name: "app-builder:pglite-bootstrap",
    apply: "serve",
    async configureServer(server) {
      if (!hasGlobbedMigrations(server.config.root)) return;
      try {
        const mod = (await server.ssrLoadModule("/src/lib/db.ts")) as {
          ensureDbReady?: () => Promise<void>;
        };
        if (typeof mod.ensureDbReady === "function") {
          await mod.ensureDbReady();
        }
      } catch (err) {
        console.error("[app-builder] DB bootstrap failed:", err);
        throw err;
      }
    },
  };
}

/**
 * Live-preview OAuth popup — handled HERE so the agent never has to create a
 * `/auth/popup` route (and cannot break it by scaffolding a React page that
 * paints the full app shell in the popup).
 *
 * `signIn` (client.ts) opens `/auth/popup?providerId=…` in a top-level window.
 * This middleware runs before TanStack Start, calls `handleAuthPopupRequest`,
 * and returns the 302 / completion HTML. Deployed apps do not use the popup
 * (full-page OAuth redirect), so `apply: "serve"` is enough.
 */
function authPopupPlugin(): Plugin {
  return {
    name: "app-builder:auth-popup",
    apply: "serve",
    configureServer(server) {
      // Register immediately (not in a returned post-hook) so we run BEFORE
      // TanStack Start / the SPA HTML fallback. A model-authored
      // `src/routes/auth/popup.tsx` React page must never win this path.
      server.middlewares.use(async (req, res, next) => {
        try {
          const rawUrl = req.url ?? "";
          const pathOnly = rawUrl.split("?", 1)[0] ?? "";
          if (pathOnly !== "/auth/popup") {
            next();
            return;
          }
          if ((req.method ?? "GET").toUpperCase() !== "GET") {
            res.statusCode = 405;
            res.setHeader("content-type", "text/plain; charset=utf-8");
            res.end("Method Not Allowed");
            return;
          }

          const host = String(
            req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost:8080",
          );
          const proto = String(
            req.headers["x-forwarded-proto"] ??
              ((req.socket as { encrypted?: boolean } | undefined)?.encrypted ? "https" : "http"),
          );
          const requestHeaders = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (value === undefined) continue;
            if (Array.isArray(value)) {
              for (const v of value) requestHeaders.append(key, v);
            } else {
              requestHeaders.set(key, value);
            }
          }
          // Ensure Host is the public preview host so Better Auth's dynamic
          // baseURL / redirect_uri match the popup origin.
          if (!requestHeaders.has("host")) requestHeaders.set("host", host);

          const request = new Request(`${proto}://${host}${rawUrl}`, {
            method: "GET",
            headers: requestHeaders,
          });

          const mod = (await server.ssrLoadModule("/src/lib/auth/popup.server.ts")) as {
            handleAuthPopupRequest: (req: Request) => Promise<Response>;
          };
          const response = await mod.handleAuthPopupRequest(request);

          res.statusCode = response.status;
          // Preserve multiple Set-Cookie headers (OAuth state + session).
          const setCookies =
            typeof response.headers.getSetCookie === "function"
              ? response.headers.getSetCookie()
              : [];
          response.headers.forEach((value, key) => {
            if (key.toLowerCase() === "set-cookie") return;
            res.setHeader(key, value);
          });
          for (const cookie of setCookies) {
            res.appendHeader("set-cookie", cookie);
          }
          const body = Buffer.from(await response.arrayBuffer());
          res.end(body);
        } catch (err) {
          console.error("[app-builder] /auth/popup handler failed:", err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("content-type", "text/plain; charset=utf-8");
            res.end("auth popup failed");
          }
        }
      });
    },
  };
}

/** Dev-server twin of server/middleware/security-headers.ts. */

/**
 * Hide staff routes under PAD_STAFF_PATH. Unprefixed /admin, /login, … and a
 * wrong prefix return the same 404 as an unknown page. Valid /{secret}/admin
 * is rewritten to /admin for the router; the browser URL keeps the prefix.
 */

function isBlockedSocialUrl(url: string): boolean {
  const pathOnly = url.split("?", 1)[0] ?? "/";
  return pathOnly === "/auth/popup"
    || pathOnly === "/api/auth/sign-in/social"
    || pathOnly === "/api/auth/signin/social"
    || pathOnly.startsWith("/api/auth/callback/")
    || pathOnly.startsWith("/api/auth/oauth2/")
    || /^\/api\/auth\/sign-in\/grok-/.test(pathOnly);
}

function blockSocialPlugin(): Plugin {
  return {
    name: "pad:block-social",
    apply: "serve",
    configureServer(server) {
      const mid = (req: { url?: string; originalUrl?: string }, res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (s?: string) => void; headersSent?: boolean }, next: () => void) => {
        const raw = req.originalUrl ?? req.url ?? "/";
        if (!isBlockedSocialUrl(raw)) {
          next();
          return;
        }
        // Rewrite to the same unknown path used for typos. Also overwrite
        // originalUrl so later /api/auth handlers (Better Auth) cannot see the
        // social route. For /api/* we end the request here: those handlers
        // are registered after our first pass and ignore a rewritten url.
        req.url = "/__pad_not_found";
        if ("originalUrl" in req) req.originalUrl = "/__pad_not_found";
        if (raw.split("?", 1)[0]?.startsWith("/api/")) {
          if (!res.headersSent) {
            res.statusCode = 404;
            res.setHeader("content-type", "text/plain; charset=utf-8");
            res.end("Not Found");
          }
          return;
        }
        next();
      };
      // Post-hook: unshift after Vite / TanStack / Better Auth middleware exist.
      return () => {
        server.middlewares.use(mid as never);
        const stack = server.middlewares.stack;
        const last = stack.pop();
        if (last) stack.unshift(last);
      };
    },
  };
}

function staffDeskPlugin(): Plugin {
  return {
    name: "pad:staff-desk",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        try {
          const rawUrl = req.url ?? "/";
          if (rawUrl.startsWith("/@") || rawUrl.startsWith("/src/") || rawUrl.startsWith("/node_modules") || rawUrl.startsWith("/@id") || rawUrl.startsWith("/@fs") || rawUrl.startsWith("/.pad")) {
            next();
            return;
          }
          const pathOnly = rawUrl.split("?", 1)[0] ?? "/";
          // Static / API that is not a page — still 404 unprefixed staff HTML,
          // but never intercept Vite internals or /api (auth and payments stay).
          const { decideStaffDesk, runWithStaffPrefix } = await server.ssrLoadModule("/src/lib/pad/staff-desk-middleware.ts") as {
            decideStaffDesk: (u: string, h: Headers) => { action: string; url?: string; prefix?: string };
            runWithStaffPrefix: <T>(prefix: string, fn: () => T) => T;
          };
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (v === undefined) continue;
            if (Array.isArray(v)) for (const item of v) headers.append(k, item);
            else headers.set(k, v);
          }
          const decision = decideStaffDesk(rawUrl, headers);
          if (decision.action === "next") {
            next();
            return;
          }
          if (decision.action === "notfound") {
            // Same unknown path the app already 404s, so the HTML matches a typo.
            req.url = "/__pad_not_found" + (rawUrl.includes("?") ? rawUrl.slice(rawUrl.indexOf("?")) : "");
            next();
            return;
          }
          req.url = decision.url;
          (req.headers as Record<string, string | string[] | undefined>)["x-pad-staff-desk"] = decision.prefix;
          res.setHeader("x-robots-tag", "noindex, nofollow");
          runWithStaffPrefix(decision.prefix!, () => next());
        } catch (err) {
          console.error("[pad] staff desk middleware failed:", err);
          next();
        }
      });
    },
  };
}

function securityHeadersPlugin(): Plugin {
  return {
    name: "pad:security-headers",
    apply: "serve",
    async configureServer(server) {
      const { securityHeaders } = await import("./scripts/security-headers.mjs");
      const headers = securityHeaders({ dev: true });
      server.middlewares.use((_req, res, next) => {
        for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
        next();
      });
    },
  };
}

// `0.0.0.0:8080` is the live-preview contract — don't change host/port.
// The dev server starts once `src/router.tsx` and `src/routes/` exist — see
// AGENTS.md § "First scaffold".
export default defineConfig(({ command, isPreview }) => ({
  server: {
    host: "0.0.0.0",
    port: 8080,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 8081,
    strictPort: true,
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    blockSocialPlugin(),
    staffDeskPlugin(),
    securityHeadersPlugin(),
    pgliteBootstrapPlugin(),
    // Before tanstackStart so /auth/popup never falls through to the SPA.
    authPopupPlugin(),
    // Dev-only /__app-env, read by scripts/check-auth-invariant.mjs.
    appEnvPlugin(),
    // PWA head + ?install=1 tutorial page; runs before Start/Nitro.
    grokPwaPlugin(),
    tailwindcss(),
    tanstackStart(),
    ...(command === "build" || isPreview
      ? [
          nitro({
            preset: process.env.NITRO_PRESET || "vercel", // NITRO_PRESET=node-server for Render/Railway
            // Auto-registers server/middleware/* (the PWA install page +
            // manifest + head-tag middleware). Nitro v3 defaults serverDir to
            // false, so removing this silently unwires /?install=1 on deploys.
            serverDir: "./server",
          }),
        ]
      : []),
    viteReact(),
  ],
}));
