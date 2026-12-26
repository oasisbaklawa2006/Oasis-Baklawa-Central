import { normalizeRole } from "@/lib/roleNormalization";
import {
  getAllowedModulesForRole,
  hasModuleAccess,
  type AppVerseModuleKey,
} from "@/lib/appverse/roleAccess";

export type CentralOrderPoolLensKey =
  | "intake"
  | "pipeline"
  | "production"
  | "packing"
  | "store_coordination"
  | "label_command"
  | "third_party"
  | "accounts_release"
  | "exceptions";

export type CentralOrderPoolLens = {
  key: CentralOrderPoolLensKey;
  label: string;
  description: string;
  route: string;
  moduleKey: AppVerseModuleKey;
};

export const CENTRAL_ORDER_POOL_LENSES: CentralOrderPoolLens[] = [
  {
    key: "intake",
    label: "WhatsApp intake",
    description: "Orders the assistant read from WhatsApp. Check them and turn them into sales orders.",
    route: "/admin/operator-inbox",
    moduleKey: "support",
  },
  {
    key: "pipeline",
    label: "Order pipeline",
    description: "Every order from confirmation to delivery.",
    route: "/admin/order-management",
    moduleKey: "orders",
  },
  {
    key: "production",
    label: "Production queue",
    description: "Orders the factory is making or about to make.",
    route: "/admin/order-management?view=production",
    moduleKey: "production",
  },
  {
    key: "packing",
    label: "Packing & dispatch queue",
    description: "Orders being packed, invoiced or loaded.",
    route: "/admin/order-management?view=packing",
    moduleKey: "packing",
  },
  {
    key: "store_coordination",
    label: "Store coordination",
    description: "Move goods between the stores.",
    route: "/admin/store-coordination",
    moduleKey: "orders",
  },
  {
    key: "label_command",
    label: "Labels",
    description: "Print and check carton labels.",
    route: "/admin/label-command-center",
    moduleKey: "orders",
  },
  {
    key: "third_party",
    label: "Bought-in goods",
    description: "Goods we buy ready made, and what is still expected.",
    route: "/admin/execution/third-party",
    moduleKey: "orders",
  },
  {
    key: "accounts_release",
    label: "Accounts & release",
    description: "Balance, final invoice, e-way bill and dispatch clearance.",
    route: "/admin/accounts-release",
    moduleKey: "accounts",
  },
  {
    key: "exceptions",
    label: "Exceptions",
    description: "Problems nobody has solved yet.",
    route: "/admin/exceptions",
    moduleKey: "exceptions",
  },
];

/** Dispatch-scoped operational roles use workflow surfaces, not the commercial order hub. */
export function isDispatchScopedOrderPoolRole(role: string | null | undefined): boolean {
  const normalized = normalizeRole(role);
  if (!normalized) return false;
  return ["DISPATCH_MANAGER", "DISPATCH_INCHARGE", "DISPATCH_HEAD", "PACKING_SUPERVISOR"].includes(normalized);
}

export function visibleCentralOrderPoolLenses(role: string | null | undefined): CentralOrderPoolLens[] {
  if (isDispatchScopedOrderPoolRole(role)) return [];
  const allowedModules = getAllowedModulesForRole(role);
  return CENTRAL_ORDER_POOL_LENSES.filter((lens) => hasModuleAccess(allowedModules, lens.moduleKey));
}

export function canAccessCentralOrderPool(role: string | null | undefined): boolean {
  if (isDispatchScopedOrderPoolRole(role)) return false;
  return visibleCentralOrderPoolLenses(role).length > 0;
}
