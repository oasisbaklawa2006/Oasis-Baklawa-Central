import { normalizeRole } from "@/lib/roleNormalization";

/**
 * Roles whose Core actions demand an authenticator sign-in (has_step_up_auth).
 * Each of them must be able to set one up, otherwise Core refuses every payment
 * verification and release they are otherwise entitled to make.
 */
export const AUTHENTICATOR_ROLES = ["SUPER_ADMIN", "OWNER", "ADMIN", "FINANCE_HEAD", "FINANCE_EXEC"] as const;

export function canUseAuthenticator(role: string | null | undefined): boolean {
  return (AUTHENTICATOR_ROLES as readonly string[]).includes(normalizeRole(role) ?? "");
}
