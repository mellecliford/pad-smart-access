/**
 * HTTP security headers shared by the dev server (vite.config.ts) and the
 * deployed Nitro server (server/middleware/security-headers.ts).
 *
 * - CSP limits where scripts, images and connections may come from. Inline
 *   scripts stay allowed because TanStack Start streams hydration data inline.
 * - frame-ancestors replaces X-Frame-Options: it blocks clickjacking by other
 *   sites while still allowing the Grok live preview to embed the app.
 * - Camera stays allowed for this origin only (the checkpoint QR scanner).
 */
export function securityHeaders({ dev = false } = {}) {
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' https://grok.com${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: wss:" : ""} https://grok.com https://*.grok.com https://*.grok.me`,
    "worker-src 'self' blob:",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://*.grok.me https://grok.com",
    "frame-ancestors 'self' https://grok.com https://*.grok.com https://*.grok-sandbox.com https://*.grokgsac.com",
  ].join("; ");
  return {
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    ...(dev ? {} : { "Strict-Transport-Security": "max-age=31536000; includeSubDomains" }),
  };
}
