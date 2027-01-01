/**
 * The roles an administrator may give a member of staff. Core decides (staff_provisionable_roles, which the browser may
 * not read) and refuses anything else; the public.roles table registers only some of them, so it cannot fill this list.
 */
export const STAFF_ROLE_GROUPS: ReadonlyArray<{ group: string; roles: ReadonlyArray<readonly [key: string, label: string]> }> = [
  { group: "Management", roles: [
    ["super_admin", "Super Admin"], ["owner", "Owner"], ["admin", "Admin"], ["operations_manager", "Operations Manager"],
  ] },
  { group: "Finance", roles: [
    ["finance_head", "Finance Head"], ["finance_exec", "Finance Executive"], ["finance_auditor", "Finance Auditor"],
  ] },
  { group: "Sales and support", roles: [
    ["sales_executive", "Sales Executive"], ["support_executive", "Support Executive"], ["catalogue_contributor", "Catalogue Contributor"],
  ] },
  { group: "Production heads", roles: [
    ["production_manager", "Production Manager"], ["hod_arabic", "Head: Arabic Sweets"], ["hod_fusion", "Head: Fusion Sweets"],
    ["hod_chocolate", "Head: Chocolate"], ["hod_dragees", "Head: Dragees"], ["hod_dates", "Head: Dates"], ["hod_bakery", "Head: Bakery"],
    ["hod_nuts", "Head: Nuts"], ["hod_assembly", "Head: Assembly"],
  ] },
  { group: "Production teams", roles: [
    ["prod_arabic_sweets", "Production: Arabic Sweets"], ["prod_fusion", "Production: Fusion Sweets"], ["prod_dates", "Production: Dates"],
    ["prod_chocolate", "Production: Chocolate"], ["prod_dragees", "Production: Dragees"], ["prod_bakery", "Production: Bakery"],
    ["prod_nuts", "Production: Nuts"], ["assembly_manager", "Assembly Manager"],
  ] },
  { group: "Stores, packing and dispatch", roles: [
    ["store_incharge", "Store In-charge"], ["store_ready_goods", "Ready Goods Store"], ["rgs_admin", "Ready Goods Admin"],
    ["store_3rd_party", "Third-party Goods Store"], ["packing_supervisor", "Packing Supervisor"], ["dispatch_head", "Dispatch Head"],
    ["dispatch_manager", "Dispatch Manager"], ["dispatch_incharge", "Dispatch In-charge"], ["security_control", "Security Control"],
    ["gate_security", "Gate Security"],
  ] },
  { group: "Outlets", roles: [["outlet_manager", "Outlet Manager"]] },
  { group: "TV screens", roles: [["tv_display", "TV: Production"], ["tv_assembly", "TV: Assembly"], ["tv_ready", "TV: Ready Goods"]] },
];

const LABELS = new Map(STAFF_ROLE_GROUPS.flatMap(({ roles }) => roles.map(([key, label]) => [key, label] as const)));

export const staffRoleKey = (role: string | null | undefined) => (role ?? "").trim().toLowerCase();
export const isAssignableStaffRole = (role: string | null | undefined) => LABELS.has(staffRoleKey(role));

/** Accounts can hold older or buyer roles that nobody can assign any more; they still need a readable name. */
export function staffRoleLabel(role: string | null | undefined): string {
  const key = staffRoleKey(role);
  const spaced = key.replace(/_/g, " ");
  return LABELS.get(key) ?? (spaced ? spaced[0].toUpperCase() + spaced.slice(1) : "No role");
}
