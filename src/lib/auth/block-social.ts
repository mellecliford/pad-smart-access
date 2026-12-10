/** Social login is disabled. These paths must 404 like any unknown API route. */
const BLOCK = [
  "/auth/popup",
  "/api/auth/sign-in/social",
  "/api/auth/signin/social",
];

export function isBlockedSocialPath(pathname: string): boolean {
  const path = pathname.split("?")[0] ?? "";
  if (BLOCK.includes(path)) return true;
  if (path.startsWith("/api/auth/callback/")) return true;
  if (path.startsWith("/api/auth/oauth2/")) return true;
  if (/^\/api\/auth\/sign-in\/grok-/.test(path)) return true;
  return false;
}
