// Demo build: the staff desks open as the seeded port owner; public pages show no account.
export type AppUser = { id: string; displayName: string | null; primaryEmail: string | null; profileImageUrl: string | null; isDevFallback: boolean };
export type CurrentUserState = { user: AppUser | null; isPending: boolean };
export const DEV_USER: AppUser = { id: "demo-owner", displayName: "Port Owner (demo)", primaryEmail: "owner@demo.pad-smart-access", profileImageUrl: null, isDevFallback: true };
const STAFF = /^\/(admin|counter|checkpoint|supervisor|company|security)/;
export function useCurrentUserState(): CurrentUserState {
  const path = typeof location !== "undefined" ? location.pathname : "/";
  return { user: STAFF.test(path) ? DEV_USER : null, isPending: false };
}
export function useCurrentUser(): AppUser | null { return useCurrentUserState().user; }
