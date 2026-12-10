/**
 * Shared request gate used by the Vite dev middleware and the Nitro middleware.
 * Never imported from client code (pulls staff-path.server).
 */
import { classifyStaffUrl, clientIpFromHeaders, ipAllowed, runWithStaffPrefix, staffAllowlist } from "@/lib/pad/staff-path.server";

export type DeskDecision =
  | { action: "next" }
  | { action: "notfound" }
  | { action: "rewrite"; url: string; prefix: string };

export function decideStaffDesk(pathnameAndQuery: string, headers: Headers): DeskDecision {
  const qIndex = pathnameAndQuery.indexOf("?");
  const pathname = qIndex >= 0 ? pathnameAndQuery.slice(0, qIndex) : pathnameAndQuery;
  const query = qIndex >= 0 ? pathnameAndQuery.slice(qIndex) : "";
  const list = staffAllowlist();
  const classified = classifyStaffUrl(pathname);

  if (classified.kind === "public") return { action: "next" };

  if (list) {
    const ip = clientIpFromHeaders(headers);
    if (!ipAllowed(ip, list)) return { action: "notfound" };
  }

  if (classified.kind === "block") return { action: "notfound" };
  return { action: "rewrite", url: (classified.rest || "/") + query, prefix: classified.prefix! };
}

export { runWithStaffPrefix };
