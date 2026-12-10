import { notFound, redirect } from "@tanstack/react-router";
import { currentStaffPrefix } from "@/lib/pad/staff-desk";
import { loadStaffGate, type StaffGate } from "@/lib/pad/staff-session";

/** 404 if this staff page was opened without the secret prefix (client or unprefixed SSR). */
export function enforceStaffDesk() {
  const prefix = currentStaffPrefix();
  if (!prefix) throw notFound();
  return prefix;
}

export function staffLoginHref(nextPath?: string) {
  const prefix = currentStaffPrefix() ?? "";
  const next = nextPath && nextPath.startsWith("/") ? `?next=${encodeURIComponent(nextPath)}` : "";
  return `${prefix}/login${next}`;
}

export function staffHomeHref() {
  return `${currentStaffPrefix() ?? ""}/admin`;
}

export async function staffPageBeforeLoad(location: { pathname: string; searchStr?: string }) {
  const prefix = enforceStaffDesk();
  const gate = await loadStaffGate();
  if (!gate.user) {
    const search = location.searchStr
      ? (location.searchStr.startsWith("?") ? location.searchStr : `?${location.searchStr}`)
      : "";
    const next = `${prefix}${location.pathname}${search}`;
    throw redirect({ href: `${prefix}/login?next=${encodeURIComponent(next)}` });
  }
  return { staffGate: gate as StaffGate };
}
