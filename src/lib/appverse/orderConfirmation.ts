/** Mirrors Core's assert_order_transition_role for submitted orders. */
const CONFIRM_ROLES = new Set(["SALES_EXECUTIVE", "SALES_EXEC", "OPERATIONS_MANAGER", "ADMIN", "SUPER_ADMIN", "OWNER"]);

export function canConfirmOrders(role: string | null | undefined): boolean {
  return CONFIRM_ROLES.has(role?.trim().toUpperCase() ?? "");
}
