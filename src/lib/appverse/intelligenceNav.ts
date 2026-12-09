import { hasModuleAccess, type AppVerseGrantedModule, type AppVerseModuleKey } from "./roleAccess";

export type IntelligenceCompetencyKey = "I01" | "I02" | "I03" | "I04" | "I05" | "I06" | "I07";

export interface IntelligenceCompetency {
  key: IntelligenceCompetencyKey;
  label: string;
  route: string;
}

/**
 * I01 (Intelligence overview) competency strip. Every destination is gated
 * on management_reporting -- the same module key Management CMD already
 * uses -- since this whole surface reads the same governed projection
 * (useManagementCommandCenter).
 */
export const INTELLIGENCE_COMPETENCIES: IntelligenceCompetency[] = [
  { key: "I02", label: "Orders & Customer Risk", route: "/admin/intelligence/orders-risk" },
  { key: "I03", label: "Finance & Collections", route: "/admin/intelligence/finance-collections" },
  { key: "I04", label: "Production & Inventory", route: "/admin/intelligence/production-inventory" },
  { key: "I05", label: "Trace & Dispatch", route: "/admin/intelligence/trace-dispatch" },
  { key: "I06", label: "WhatsApp & Support", route: "/admin/intelligence/whatsapp-support" },
  { key: "I07", label: "Compliance & Governance", route: "/admin/intelligence/compliance-governance" },
];

export type IntelligenceToolKey =
  | "E01"
  | "E02"
  | "E03"
  | "E04"
  | "E05"
  | "E06"
  | "E07"
  | "E08"
  | "E09"
  | "S04"
  | "D05";

export interface IntelligenceTool {
  key: IntelligenceToolKey;
  label: string;
  route: string;
  moduleKey: AppVerseModuleKey;
}

/**
 * Side tool rail. Routes and module keys are cross-checked against
 * centralAdminModuleAuthorityMatrix.ts, not invented.
 */
export const INTELLIGENCE_TOOLS: IntelligenceTool[] = [
  { key: "E01", label: "Operational Search", route: "/admin/operational-search", moduleKey: "cmd_war_room" },
  { key: "E02", label: "Live Work Queues", route: "/admin/live-work-queues", moduleKey: "cmd_war_room" },
  { key: "E03", label: "Entity Explorer", route: "/admin/entity-graph-explorer", moduleKey: "cmd_war_room" },
  { key: "E04", label: "Audit Log", route: "/admin/audit", moduleKey: "audit" },
  { key: "E05", label: "Products & Catalogue", route: "/admin/products", moduleKey: "products" },
  { key: "E06", label: "Customers & Sales", route: "/admin/clients", moduleKey: "clients" },
  { key: "E07", label: "Accounts Release", route: "/admin/accounts-release", moduleKey: "accounts" },
  { key: "E08", label: "Dispatch Completion", route: "/admin/dispatch-completion", moduleKey: "dispatch" },
  { key: "E09", label: "Dispatch Finalization", route: "/admin/dispatch-finalization", moduleKey: "dispatch" },
  { key: "S04", label: "Scan Timeline", route: "/admin/scan-timeline", moduleKey: "inventory" },
  { key: "D05", label: "Display Management", route: "/admin/display-management", moduleKey: "settings" },
];

export function getVisibleIntelligenceTools(
  allowedModules: readonly AppVerseGrantedModule[],
): IntelligenceTool[] {
  return INTELLIGENCE_TOOLS.filter((tool) => hasModuleAccess(allowedModules, tool.moduleKey));
}
