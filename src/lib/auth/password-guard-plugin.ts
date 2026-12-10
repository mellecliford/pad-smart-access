import { createAuthMiddleware, APIError } from "better-auth/api";
import type { BetterAuthPlugin } from "better-auth";
import { auditLogin, loginGuardStatus, recordLoginFailure, recordLoginSuccess } from "./login-guard.server";

function ipFrom(ctx: { request?: Request; headers?: Headers }): string {
  const h = ctx.request?.headers ?? ctx.headers;
  const fwd = h?.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || h?.get("x-real-ip") || "local";
}

function emailFrom(ctx: { body?: unknown }): string {
  const b = ctx.body as { email?: string } | undefined;
  return String(b?.email ?? "");
}

const paths = new Set(["/sign-in/email", "/sign-up/email"]);

export function passwordLoginGuard(): BetterAuthPlugin {
  return {
    id: "pad-password-guard",
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => Boolean(ctx.path && paths.has(ctx.path)),
          handler: createAuthMiddleware(async (ctx) => {
            const email = emailFrom(ctx);
            const ip = ipFrom(ctx);
            const st = loginGuardStatus(ip, email);
            if (!st.ok) {
              await auditLogin("lockout", ip, email, { retryAfterSec: st.retryAfterSec });
              throw new APIError("TOO_MANY_REQUESTS", {
                message: `Too many attempts. Try again in ${st.retryAfterSec} seconds.`,
              });
            }
          }),
        },
      ],
      after: [
        {
          matcher: (ctx: { path?: string }) => Boolean(ctx.path && paths.has(ctx.path)),
          handler: createAuthMiddleware(async (ctx) => {
            const email = emailFrom(ctx);
            const ip = ipFrom(ctx);
            const err = (ctx.context as { returned?: { error?: unknown } })?.returned;
            const failed = Boolean((ctx as { error?: unknown }).error) || Boolean((err as { error?: unknown })?.error);
            const kind = ctx.path?.includes("sign-up") ? "signup" : "ok";
            if (failed) {
              const r = recordLoginFailure(ip, email);
              await auditLogin(r.locked ? "lockout" : "failed", ip, email, { locked: r.locked });
            } else {
              recordLoginSuccess(ip, email);
              await auditLogin(kind === "signup" ? "signup" : "ok", ip, email, {});
            }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
