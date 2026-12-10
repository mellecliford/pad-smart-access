/** Adds OWASP-recommended security headers to every deployed response. */
import { securityHeaders } from "../../scripts/security-headers.mjs";

const HEADERS = securityHeaders({ dev: false });

interface SecEvent {
  res?: { headers?: Headers };
}

export default async function securityHeadersMiddleware(
  event: SecEvent,
  next: () => unknown | Promise<unknown>,
): Promise<unknown> {
  try {
    for (const [k, v] of Object.entries(HEADERS)) event.res?.headers?.set(k, v);
  } catch {
    /* fall through to the response copy below */
  }
  const result = await next();
  if (result instanceof Response) {
    const headers = new Headers(result.headers);
    for (const [k, v] of Object.entries(HEADERS)) if (!headers.has(k)) headers.set(k, v);
    return new Response(result.body, { status: result.status, statusText: result.statusText, headers });
  }
  return result;
}
