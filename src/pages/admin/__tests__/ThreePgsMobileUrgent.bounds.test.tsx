import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadThreePgsCommandCentreSnapshotSafe } from "@/lib/threePgsSnapshotLoader";
import ThreePgsMobileUrgent from "../ThreePgsMobileUrgent";
import { EMPTY_THREE_PGS_SNAPSHOT, threePgsUrgentQueueMayBeIncomplete, type Snapshot } from "../threePgsCommandCentreModel";

vi.mock("@/lib/threePgsSnapshotLoader", () => ({
  loadThreePgsCommandCentreSnapshotSafe: vi.fn(),
  applyThreePgsSnapshotLoadResult: (previous: Snapshot, result: { snapshot: Snapshot | null }) => result.snapshot ?? previous,
}));

const closedProcurement: Snapshot["procurement"] = Array.from({ length: 100 }, (_, i) => ({
  id: "p" + i, requirement_number: "P-" + i, sku: "BOX",
  destination_store_code: "3PGS", shortage_qty: 0, fulfilled_qty: 1,
  vendor_reference: null, expected_at: null, status: "closed",
}));
const cancelledReceipts: Snapshot["receipts"] = Array.from({ length: 100 }, (_, i) => ({
  id: "r" + i, receipt_number: "R-" + i, destination_store_code: "3PGS",
  status: "cancelled", created_at: "2026-12-01T00:00:00Z",
}));

function renderSnapshot(snapshot: Snapshot) {
  vi.mocked(loadThreePgsCommandCentreSnapshotSafe).mockResolvedValue({ snapshot, error: null });
  return render(<MemoryRouter><ThreePgsMobileUrgent /></MemoryRouter>);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("3PGS mobile urgent source bounds", () => {
  it("keeps the global procurement warning without qualifying an unrelated empty urgent queue", async () => {
    renderSnapshot({ ...EMPTY_THREE_PGS_SNAPSHOT, procurement: closedProcurement });
    expect(await screen.findByText("No urgent 3PGS work right now.")).toBeInTheDocument();
    expect(screen.getByTestId("three-pgs-read-limit")).toHaveTextContent("procurement (100)");
    expect(screen.queryByText("No urgent items in the returned subset; additional items may exist.")).not.toBeInTheDocument();
  });

  it("qualifies an empty queue when capped receipt rows were excluded by client filtering", async () => {
    renderSnapshot({ ...EMPTY_THREE_PGS_SNAPSHOT, receipts: cancelledReceipts });
    expect(await screen.findByText("No urgent items in the returned subset; additional items may exist.")).toBeInTheDocument();
    expect(screen.getByTestId("three-pgs-read-limit")).toHaveTextContent("receipts (100)");
    expect(screen.queryByText("No urgent 3PGS work right now.")).not.toBeInTheDocument();
  });

  it("uses only demand, assembly and receipt caps, with exact inclusive boundaries", () => {
    const demand = { demand_id: "d", demand_reference: "D", demand_source_type: "pna", priority_rank: 1, sku: "BOX", location_code: "3PGS", outstanding_qty: 1 };
    const assembly = { id: "a", requirement_number: "A", sku: "BOX", source_store_code: "3PGS", requested_qty: 1, fulfilled_qty: 0, status: "open", priority: "urgent" };
    const balance = { id: "b", sku: "BOX", location_code: "3PGS", available_qty: 1, reserved_qty: 0, picked_qty: 0, damaged_qty: 0, expired_qty: 0, quarantine_qty: 0 };
    expect(threePgsUrgentQueueMayBeIncomplete({ ...EMPTY_THREE_PGS_SNAPSHOT, procurement: closedProcurement, balances: Array(1000).fill(balance) })).toBe(false);
    expect(threePgsUrgentQueueMayBeIncomplete({ ...EMPTY_THREE_PGS_SNAPSHOT, demand: Array(100).fill(demand) })).toBe(true);
    expect(threePgsUrgentQueueMayBeIncomplete({ ...EMPTY_THREE_PGS_SNAPSHOT, assembly: Array(100).fill(assembly) })).toBe(true);
    expect(threePgsUrgentQueueMayBeIncomplete({ ...EMPTY_THREE_PGS_SNAPSHOT, demand: Array(99).fill(demand), assembly: Array(99).fill(assembly), receipts: cancelledReceipts.slice(0, 99) })).toBe(false);
  });
});
