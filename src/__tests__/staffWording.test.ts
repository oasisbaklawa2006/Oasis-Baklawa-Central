import { describe, expect, it } from "vitest";
import { source } from "./sources";

// Audit P1-02 / G3-12: staff screens must not show build notes, table or function names, or ticket numbers.
const BANNED: Record<string, string[]> = {
  "components/admin/GovernanceBoardLiveNotice.tsx": ["VITE_", "tables:", "derivedFromTables", "missingSignals.slice"],
  "pages/admin/FinanceGovernanceBoard.tsx": ["Point 80", "Persisted finance_review_evidence", "Core GRANTED", "Core REVOKED", "Forbidden:", "bundle.point80ControlMode}"],
  "pages/admin/DispatchReadinessBoard.tsx": ["(4D)", "<strong>gate_eligible", "<code", "Forbidden actions", "UI guard", "bundle.persistenceMode}"],
  "pages/admin/ReservationBoard.tsx": ["Governance-first", "design reference", "Governance timeline"],
  "components/admin/ReservationGovernancePanel.tsx": ["(4F)", "(4G)", "<code", "Staging prerequisites", "on staging", "<p>orderId:", "<p>scanReference:"],
  "pages/admin/ManagementCommandCenterView.tsx": ["#255", "Governed reporting", "{metric.source}", "Production anchor", "financeAuthorityMap"],
  "pages/admin/LiveWorkQueues.tsx": ["{feed?.source", "production_jobs ·", "canonical departments", "(Governed)", "feeds?.allWarnings"],
  "pages/admin/StoreCoordination.tsx": ["factory_inventory (", "deriveStoreStockConfidence over", "Outlet ID", "Save draft", "pending backend", "Submit to backend"],
  "pages/admin/ThreePgsCommandCentre.tsx": ["R4.5", "read from inventory_stock_balances"],
  "pages/admin/ThreePgsProcurementQueue.tsx": ["Core credits"],
  "pages/admin/DisplayManagement.tsx": ["Task 4 Central", "{bootstrap}"],
  "components/WhatsAppPermissionRoute.tsx": ["Core did not grant"],
  "pages/admin/StockFinalizationBoard.tsx": ["Phase 4G\n", "Code guard patterns"],
  "pages/admin/DispatchCompletionBoard.tsx": ["Phase 4D —", "(4B)", "(4C)", "(4E)", "{bundle.persistenceMode}"],
  "pages/admin/ScanTimeline.tsx": ["barcode-scan-ingest edge function"],
  "pages/admin/CustomerTimelinePreview.tsx": ["in Phase 3H"],
  "pages/admin/InventoryReceiving.tsx": ["Governed Phase 4", "transactional RPCs"],
  "lib/operational-search/searchBackfillPlan.ts": ["Run migration"],
};

describe("staff screens use plain wording", () => {
  it.each(Object.entries(BANNED))("%s", (file, phrases) => {
    const text = source(file);
    expect(phrases.filter((phrase) => text.includes(phrase))).toEqual([]);
  });
});
