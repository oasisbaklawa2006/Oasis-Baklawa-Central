import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import CentralOrderPoolCommandCentre from "../CentralOrderPoolCommandCentre";
import { EMPTY_CENTRAL_ORDER_POOL_SNAPSHOT } from "@/lib/centralOrderPool/centralOrderPoolModel";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ role: "super_admin" }) }));
vi.mock("@/lib/centralOrderPool/centralOrderPoolSnapshotLoader", async (original) => ({
  ...(await original<typeof import("@/lib/centralOrderPool/centralOrderPoolSnapshotLoader")>()),
  loadCentralOrderPoolSnapshot: vi.fn(async () => ({
    snapshot: EMPTY_CENTRAL_ORDER_POOL_SNAPSHOT,
    error: "Failed to load Central Order Pool snapshot",
  })),
}));

describe("Central Order Pool when the read fails", () => {
  it("does not report zero orders", async () => {
    render(
      <MemoryRouter>
        <CentralOrderPoolCommandCentre />
      </MemoryRouter>,
    );
    await screen.findByText("Failed to load Central Order Pool snapshot");
    await screen.findByText("Orders could not be read. Refresh to try again.");
    expect(screen.queryByText("No orders yet.")).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
  });
});
