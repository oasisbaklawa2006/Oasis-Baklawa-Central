import { hasModuleAccess, type AppVerseGrantedModule } from "./roleAccess";

export type LaunchDestinationGroup = "central" | "operations_governance" | "trace";

export interface LaunchDestinationContext {
  allowedModules: readonly AppVerseGrantedModule[];
  role: string | null;
  whatsAppPermissions: ReadonlySet<string>;
}

export interface LaunchDestination {
  key: string;
  label: string;
  /** Shown as "label · requirement", per the design pack. */
  requirement: string;
  group: LaunchDestinationGroup;
  /** "separate_session" destinations leave this app's session (L02). */
  kind: "in_session" | "separate_session";
  to: string;
  isVisible: (ctx: LaunchDestinationContext) => boolean;
}

/**
 * L01 (Appverse launch). Every destination and its gate is cross-checked
 * against the live route/module registry (centralAdminModuleAuthorityMatrix.ts)
 * or App.tsx's own role allowlist (OPERATIONS_CONTROLLER_ROLES) -- never a
 * guessed permission.
 *
 * Trace's own deep links (/gate, /cartons, /dpl, /dispatch, /trace) belong to
 * the separate oasis-trace app; this session has no verified base URL for
 * that app, so the Trace destination below points at the real in-repo
 * Trace-context entry point instead of a fabricated external URL.
 */
export const LAUNCH_DESTINATIONS: LaunchDestination[] = [
  {
    key: "order-management",
    label: "Order Management",
    requirement: "orders",
    group: "central",
    kind: "in_session",
    to: "/admin/order-management",
    isVisible: (ctx) => hasModuleAccess(ctx.allowedModules, "orders"),
  },
  {
    key: "accounts-release",
    label: "Accounts Release",
    requirement: "accounts",
    group: "central",
    kind: "in_session",
    to: "/admin/accounts-release",
    isVisible: (ctx) => hasModuleAccess(ctx.allowedModules, "accounts"),
  },
  {
    key: "live-work-queues",
    label: "Live Work Queues",
    requirement: "cmd_war_room",
    group: "central",
    kind: "in_session",
    to: "/admin/live-work-queues",
    isVisible: (ctx) => hasModuleAccess(ctx.allowedModules, "cmd_war_room"),
  },
  {
    key: "whatsapp-inbox",
    label: "WhatsApp Inbox",
    requirement: "support + wa.intake.read",
    group: "central",
    kind: "in_session",
    to: "/admin/operator-inbox",
    isVisible: (ctx) =>
      hasModuleAccess(ctx.allowedModules, "support") && ctx.whatsAppPermissions.has("wa.intake.read"),
  },
  {
    key: "handheld",
    label: "Handheld",
    requirement: "route allowlist",
    group: "operations_governance",
    kind: "in_session",
    to: "/operations-controller",
    isVisible: (ctx) => OPERATIONS_CONTROLLER_ROLES.has((ctx.role ?? "").trim().toUpperCase()),
  },
  {
    key: "management-cmd",
    label: "Management CMD",
    requirement: "management_reporting",
    group: "operations_governance",
    kind: "in_session",
    to: "/admin/management-command-center",
    isVisible: (ctx) => hasModuleAccess(ctx.allowedModules, "management_reporting"),
  },
  {
    key: "display-management",
    label: "Display Management",
    requirement: "settings",
    group: "operations_governance",
    kind: "in_session",
    to: "/admin/display-management",
    isVisible: (ctx) => hasModuleAccess(ctx.allowedModules, "settings"),
  },
  {
    key: "trace",
    label: "Trace",
    requirement: "approved scope only",
    group: "trace",
    kind: "separate_session",
    to: "/admin/scan-timeline",
    isVisible: (ctx) => hasModuleAccess(ctx.allowedModules, "inventory"),
  },
];

/**
 * Mirrors App.tsx's OPERATIONS_CONTROLLER_ROLES exactly (ADMIN_STAFF_ROLES
 * minus the dispatch/packing floor roles excluded from the handheld war
 * room by URL). Duplicated as a frozen set rather than imported, to avoid
 * a lib module depending on the root route-composition file; kept in sync
 * by launchDestinations.test.ts, which reconciles this set against
 * App.tsx's own source the same way macroOrderDispatchClosure.test.ts does.
 */
const OPERATIONS_CONTROLLER_ROLES = new Set([
  "SUPER_ADMIN", "ADMIN",
  "FINANCE_HEAD", "FINANCE_EXEC",
  "OPERATIONS_MANAGER", "PRODUCTION_MANAGER",
  "HOD_ARABIC", "HOD_FUSION", "HOD_CHOCOLATE", "HOD_BAKERY", "HOD_NUTS", "HOD_ASSEMBLY", "HOD_DRAGEES", "HOD_DATES",
  "STORE_INCHARGE", "SECURITY_CONTROL", "SUPPORT_EXECUTIVE", "ASSEMBLY_MANAGER",
  "STORE_READY_GOODS", "STORE_3RD_PARTY", "GATE_SECURITY", "RGS_ADMIN",
  "PROD_ARABIC_SWEETS", "PROD_CHOCOLATE", "PROD_DRAGEES", "PROD_FUSION", "PROD_DATES", "PROD_BAKERY", "PROD_NUTS",
  "TV_DISPLAY", "TV_ASSEMBLY", "TV_READY",
  "CATALOGUE_CONTRIBUTOR",
]);

export function getVisibleLaunchDestinations(ctx: LaunchDestinationContext): LaunchDestination[] {
  return LAUNCH_DESTINATIONS.filter((destination) => destination.isVisible(ctx));
}

export function getLaunchDestination(key: string): LaunchDestination | undefined {
  return LAUNCH_DESTINATIONS.find((destination) => destination.key === key);
}
