import { describe, expect, it } from "vitest";
import { source } from "./sources";

// Audit P3-03: a field must be nameable by a screen reader, not only hinted by grey placeholder text.
const FIELDS: [string, string][] = [
  ["pages/admin/DisplayManagement.tsx", "Enrollment code"],
  ["pages/admin/DisplayManagement.tsx", "Device ID"],
  ["pages/admin/DisplayManagement.tsx", "Assigned surface"],
  ["pages/admin/DisplayManagement.tsx", "Screen name"],
  ["pages/admin/DisplayManagement.tsx", "Screen location"],
  ["pages/admin/ThreePgsCommandCentre.tsx", "Filter by SKU"],
  ["pages/admin/RgsReports.tsx", "Filter by SKU"],
  ["pages/admin/RgsStockPosition.tsx", "Filter by SKU"],
  ["pages/admin/CustomerTimelinePreview.tsx", "Order ID"],
  ["pages/admin/CustomerTimelinePreview.tsx", "Order reference"],
  ["components/admin/OrderLocatorPanel.tsx", "Order number"],
  ["pages/admin/RgsProductionDemandPlanner.tsx", "SKU"],
  ["pages/admin/RgsProductionDemandPlanner.tsx", "Quantity"],
  ["pages/admin/RgsProductionDemandPlanner.tsx", "Reference"],
  ["pages/admin/AssemblyManagement.tsx", "Order number"],
  ["pages/admin/ThirdPartyPackingMaterialCatalogue.tsx", "Search packing material"],
  ["pages/admin/AdminAudit.tsx", "Search the audit trail"],
  ["pages/admin/AdminProducts.tsx", "Search products"],
  ["pages/admin/AdminUsers.tsx", "Search users"],
  ["pages/admin/AdminUsers.tsx", "Filter by role"],
  ["pages/admin/AdminPricing.tsx", "Search products"],
  ["pages/admin/AdminInventory.tsx", "Search products"],
  ["pages/admin/AdminLogistics.tsx", "Reason for blocking the date"],
  ["pages/admin/OperationalGlobalSearch.tsx", "Search orders and records"],
  ["components/admin/ReservationGovernancePanel.tsx", "Source location"],
  ["components/admin/ReservationGovernancePanel.tsx", "Reserve quantity"],
  ["components/admin/ReservationGovernancePanel.tsx", "Carton barcode"],
  ["components/admin/ReservationGovernancePanel.tsx", "Opening quantity"],
];

describe("form fields have names", () => {
  it.each(FIELDS)("%s: %s", (file, name) => {
    expect(source(file)).toContain(`aria-label="${name}"`);
  });
});
