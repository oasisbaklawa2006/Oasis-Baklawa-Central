/** Who may open the Packing & Assembly page. The route guard and the menu both read this list. */
export const PACKING_FLOOR_ROLES = [
  "SUPER_ADMIN", "ADMIN", "OPERATIONS_MANAGER", "PRODUCTION_MANAGER", "HOD_ASSEMBLY", "ASSEMBLY_MANAGER", "PACKING_SUPERVISOR",
  "INVENTORY_MANAGER", "STORE_INCHARGE", "STORE_READY_GOODS", "RGS_ADMIN", "STORE_3RD_PARTY",
  "DISPATCH_MANAGER", "DISPATCH_INCHARGE", "DISPATCH_HEAD",
];
export const canOpenPackingFloor = (role: string | null) => role !== null && PACKING_FLOOR_ROLES.includes(role);
