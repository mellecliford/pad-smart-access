import type { LocationRewrite } from "@tanstack/react-router";

/** First path segment of every staff URL, after the secret prefix. Safe to ship in the client bundle. */
export const STAFF_ROOTS = [
  "admin",
  "login",
  "checkpoint",
  "counter",
  "supervisor",
  "company",
  "security",
] as const;
export type StaffRoot = (typeof STAFF_ROOTS)[number];

const ROOT_SET = new Set<string>(STAFF_ROOTS);

export function isStaffRoot(seg: string | undefined): seg is StaffRoot {
  return Boolean(seg && ROOT_SET.has(seg));
}

/**
 * If the browser URL is /{prefix}/admin/… or /{prefix}/login, return `/{prefix}`.
 * The secret itself is never stored here — it is read from the address bar once
 * the owner has opened the real staff URL.
 */
export function deskPrefixFromPathname(pathname: string): string | undefined {
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length >= 2 && isStaffRoot(parts[1]) && parts[0] !== "account") return `/${parts[0]}`;
  return undefined;
}

/** Per-request prefix the server middleware stashes on globalThis (AsyncLocalStorage). */
export function staffPrefixFromAls(): string | undefined {
  try {
    const als = (globalThis as { __padStaffDeskAls?: { getStore?: () => string | undefined } }).__padStaffDeskAls;
    return als?.getStore?.();
  } catch {
    return undefined;
  }
}

export function currentStaffPrefix(): string | undefined {
  if (typeof window !== "undefined") return deskPrefixFromPathname(window.location.pathname);
  return staffPrefixFromAls();
}

export function staffDeskRewrite(): LocationRewrite {
  return {
    input: ({ url }) => {
      const prefix = currentStaffPrefix();
      if (!prefix) return url;
      if (url.pathname === prefix) url.pathname = "/";
      else if (url.pathname.startsWith(`${prefix}/`)) url.pathname = url.pathname.slice(prefix.length);
      return url;
    },
    output: ({ url }) => {
      const prefix = currentStaffPrefix();
      if (!prefix || url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)) return url;
      url.pathname = `${prefix}${url.pathname}`;
      return url;
    },
  };
}

function asUrl(value: string | URL, base: URL): URL {
  return value instanceof URL ? value : new URL(value, base);
}

export function composeRewrite(a?: LocationRewrite, b?: LocationRewrite): LocationRewrite | undefined {
  if (!a) return b;
  if (!b) return a;
  return {
    input: ({ url }) => {
      const u1 = asUrl(a.input ? (a.input({ url }) ?? url) : url, url);
      return asUrl(b.input ? (b.input({ url: u1 }) ?? u1) : u1, u1);
    },
    output: ({ url }) => {
      const u1 = asUrl(b.output ? (b.output({ url }) ?? url) : url, url);
      return asUrl(a.output ? (a.output({ url: u1 }) ?? u1) : u1, u1);
    },
  };
}
