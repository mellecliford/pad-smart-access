import { createServerFn } from "@tanstack/react-start";

/** Staff session + access profile, resolved on the server so the desk can render without a spinner. */
export const loadStaffGate = createServerFn({ method: "GET" }).handler(async () => {
  const { getSessionUser, requireUserId } = await import("@/lib/auth/verify.server");
  const session = await getSessionUser();
  let userId = session?.id ?? null;
  if (!userId) {
    try { userId = await requireUserId(); } catch { userId = null; }
  }
  if (!userId) return { user: null, access: null };
  const { staffByUser } = await import("@/lib/pad/store.server");
  const access = await staffByUser(userId);
  return {
    user: { id: userId, email: session?.email ?? access.user?.email ?? null, displayName: access.user?.name ?? null },
    access,
  };
});
export type StaffGate = Awaited<ReturnType<typeof loadStaffGate>>;
