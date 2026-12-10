import { decideStaffDesk, runWithStaffPrefix } from "../../src/lib/pad/staff-desk-middleware";

interface NitroEvent {
  path?: string;
  url?: string;
  node?: { req?: { url?: string; headers?: Record<string, string | string[] | undefined> } };
  headers?: Headers | Record<string, string>;
}

function asHeaders(event: NitroEvent): Headers {
  const h = new Headers();
  const src = event.headers;
  if (src && typeof (src as Headers).get === "function") return src as Headers;
  if (event.node?.req?.headers) {
    for (const [k, v] of Object.entries(event.node.req.headers)) {
      if (v === undefined) continue;
      if (Array.isArray(v)) for (const item of v) h.append(k, item);
      else h.set(k, v);
    }
  }
  return h;
}

export default async function staffDeskMiddleware(
  event: NitroEvent,
  next: () => unknown | Promise<unknown>,
): Promise<unknown> {
  const raw = event.node?.req?.url ?? event.path ?? event.url ?? "/";
  const decision = decideStaffDesk(raw, asHeaders(event));
  if (decision.action === "next") return next();
  if (decision.action === "notfound") {
    if (event.node?.req) event.node.req.url = "/__pad_not_found";
    if (typeof event.path === "string") event.path = "/__pad_not_found";
    return next();
  }
  if (event.node?.req) event.node.req.url = decision.url;
  if (typeof event.path === "string") event.path = decision.url.split("?")[0];
  if (event.node?.req?.headers) event.node.req.headers["x-pad-staff-desk"] = decision.prefix;
  const result = await runWithStaffPrefix(decision.prefix, () => next());
  if (result instanceof Response) {
    const headers = new Headers(result.headers);
    headers.set("x-robots-tag", "noindex, nofollow");
    return new Response(result.body, { status: result.status, statusText: result.statusText, headers });
  }
  return result;
}
