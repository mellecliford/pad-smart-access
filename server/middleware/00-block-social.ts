import { isBlockedSocialPath } from "../../src/lib/auth/block-social";

interface NitroEvent {
  path?: string;
  url?: string;
  node?: { req?: { url?: string; originalUrl?: string } };
}

export default async function blockSocialMiddleware(
  event: NitroEvent,
  next: () => unknown | Promise<unknown>,
): Promise<unknown> {
  const raw = event.node?.req?.url ?? event.path ?? event.url ?? "/";
  const path = raw.split("?")[0] ?? "/";
  if (!isBlockedSocialPath(path)) return next();
  // Do not fall through to Better Auth for leftover social routes.
  return new Response("Not Found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
}
