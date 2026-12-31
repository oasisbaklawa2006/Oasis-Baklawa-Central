import type { LucideIcon } from "lucide-react";
import type { AppVerseModuleKey } from "@/lib/appverse/roleAccess";

export type AdminNavKey =
  | "home" | "orders" | "customers" | "production" | "stores" | "dispatch"
  | "finance" | "products" | "reports" | "setup" | "records";

export interface AdminNavItem {
  to: string;
  icon: LucideIcon;
  label: string;
  end?: boolean;
  moduleKey: AppVerseModuleKey;
}

/** One group of the Central menu: the screens that serve one job. */
export interface AdminNavSection {
  key: AdminNavKey;
  title: string;
  /** Fits under a phone tab. */
  shortTitle: string;
  icon: LucideIcon;
  items: AdminNavItem[];
}

/** The groups a role works in most, first. Groups not named follow in menu order. */
function priorityForRole(role: string): AdminNavKey[] {
  if (role.startsWith("FINANCE")) return ["finance", "orders"];
  if (role.startsWith("DISPATCH") || role === "PACKING_SUPERVISOR") return ["dispatch", "production"];
  if (role.startsWith("HOD_") || role.startsWith("PROD") || role === "ASSEMBLY_MANAGER") return ["production", "orders"];
  if (role.startsWith("STORE") || role === "RGS_ADMIN") return ["stores", "orders", "production"];
  if (role === "SUPPORT_EXECUTIVE") return ["customers", "orders"];
  if (role === "OPERATIONS_MANAGER") return ["production", "stores", "dispatch"];
  return ["orders", "customers", "production"];
}

/** The groups that get their own phone tab, beside Home. */
export function getTabSections(sections: readonly AdminNavSection[], role: string | null | undefined, count = 3): AdminNavSection[] {
  const priority = priorityForRole(role?.trim().toUpperCase() ?? "");
  // Look-up groups never take a tab from a group where work is done.
  const lookUp: AdminNavKey[] = ["reports", "setup", "records"];
  const rank = (section: AdminNavSection): number => {
    if (lookUp.includes(section.key)) return priority.length + 1;
    const at = priority.indexOf(section.key);
    return at === -1 ? priority.length : at;
  };
  return sections
    .filter((section) => section.key !== "home")
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, count);
}

/** The group holding the screen now open, preferring an exact match on the query (order board views). */
export function findActiveSection(sections: readonly AdminNavSection[], pathname: string, search: string): AdminNavKey | null {
  const full = `${pathname}${search}`;
  const exact = sections.find((section) => section.items.some((item) => item.to === full));
  if (exact) return exact.key;
  let best: { key: AdminNavKey; length: number } | null = null;
  for (const section of sections) {
    for (const item of section.items) {
      const path = item.to.split("?")[0];
      const matches = pathname === path || (path !== "/admin" && pathname.startsWith(`${path}/`));
      if (matches && (best === null || path.length > best.length)) best = { key: section.key, length: path.length };
    }
  }
  return best?.key ?? null;
}
