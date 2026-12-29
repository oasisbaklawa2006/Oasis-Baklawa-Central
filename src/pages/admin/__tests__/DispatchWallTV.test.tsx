import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DispatchWallTV from "@/pages/admin/DispatchWallTV";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) as unknown } }));

const order = { order_id: "a1", order_number: "SO-100", customer: "Sample Sweets", due_date: "2026-12-28", cleared: false, cartons: 3, items: 2, courier: null, tracking: null, instructions: null };

describe("DispatchWallTV", () => {
  beforeEach(() => rpc.mockReset());

  it("shows a late, uncleared order as one not to load", async () => {
    rpc.mockResolvedValue({ data: { server_now: "2026-12-29T10:00:00Z", today: "2026-12-29", total: 1, late: 1, due_today: 0, cleared: 0, orders: [order] }, error: null });
    render(<DispatchWallTV />);
    expect(await screen.findByText("SO-100 • Sample Sweets")).toBeInTheDocument();
    expect(screen.getByText("Not cleared yet. Do not load.")).toBeInTheDocument();
    expect(screen.getByText("1 order past the dispatch date")).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith("dispatch_tv_board_v1");
  });

  it("never shows an empty queue as good news when the read fails", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "DISPATCH_TV_ROLE_REQUIRED" } });
    render(<DispatchWallTV />);
    expect(await screen.findByText("The dispatch queue could not be read. Retrying.")).toBeInTheDocument();
    expect(screen.queryByText("No packed orders are waiting.")).not.toBeInTheDocument();
  });
});
