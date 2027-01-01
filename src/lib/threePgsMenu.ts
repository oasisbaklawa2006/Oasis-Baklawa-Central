import { canAccessThreePgsMobileUrgent, canAccessThreePgsOperator, canAccessThreePgsSatelliteAdminShell } from "@/lib/threePgsAccess";

/**
 * 3PGS screens have narrower guards than the inventory module that lists them.
 * The menu asks this so it never offers a link that only sends the user back.
 */
export function isThreePgsLinkRefused(path: string, role: string | null | undefined): boolean {
  switch (path) {
    case "/admin/3pgs-procurement-queue":
    case "/admin/3pcs-store":
    case "/admin/3pgs-outlet-bookings":
      return !canAccessThreePgsOperator(role);
    case "/admin/3pgs-visibility":
      return !canAccessThreePgsSatelliteAdminShell(role);
    case "/admin/3pgs-mobile-urgent":
      return !canAccessThreePgsMobileUrgent(role);
    default:
      return false;
  }
}
