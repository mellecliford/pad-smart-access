/** First-owner set-up is allowed only when no super_admin exists, and only with a code in production. */
export function ownerSetupIsOpen(input: { superAdminCount: number; bootstrapCode: string; nodeEnv: string }): boolean {
  if (input.superAdminCount > 0) return false;
  if (!input.bootstrapCode && input.nodeEnv === "production") return false;
  return true;
}
