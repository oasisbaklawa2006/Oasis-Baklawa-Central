import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import InventoryBins from "../InventoryBins";
import { groupRacks } from "@/lib/inventoryBins/bins";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), rows: vi.fn(), stores: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mocks.rpc,
    from: () => ({
      select: () => ({
        eq: (_column: string, store: string) => {
          mocks.stores.push(store);
          return { order: () => ({ limit: () => Promise.resolve(mocks.rows()) }) };
        },
      }),
    }),
  },
}));

const bin = (rack: string, code: string, active = true) => ({ id: code, zone_code: "A", rack_code: rack, shelf_code: "01", bin_code: code, storage_class: "ambient", active });
const show = () => render(<MemoryRouter><InventoryBins /></MemoryRouter>);

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: [{}, {}], error: null });
  mocks.rows.mockReset().mockReturnValue({ data: [bin("R1", "FG-A-R1-01-01"), bin("R2", "FG-A-R2-01-01", false)], error: null });
  mocks.stores.length = 0;
});

describe("InventoryBins", () => {
  it("groups bins by zone and rack in the order given", () => {
    expect(groupRacks([bin("R1", "a"), bin("R2", "b"), bin("R1", "c")]).map((r) => [r.rack, r.bins.length])).toEqual([["R1", 2], ["R2", 1]]);
  });

  it("lists the racks of the chosen store and reads again when the store changes", async () => {
    show();
    expect(await screen.findByText("Zone A, rack R1")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Store"), { target: { value: "3PGS" } });
    await waitFor(() => { expect(mocks.stores).toContain("3PGS"); });
  });

  it("sends the rack to Core", async () => {
    show();
    await screen.findByText("Zone A, rack R1");
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "b" } });
    fireEvent.change(screen.getByLabelText("Rack"), { target: { value: "r3" } });
    fireEvent.click(screen.getByRole("button", { name: "Add bins" }));
    await waitFor(() => { expect(mocks.rpc).toHaveBeenCalledWith("add_b2b_inventory_bins", { p_store_code: "FINISHED_GOODS", p_zone_code: "b", p_rack_code: "r3", p_shelves: 4, p_bins_per_shelf: 4, p_storage_class: "ambient" }); });
  });

  it("does not offer labels for a rack that is switched off, and says when the read fails", async () => {
    show();
    await screen.findByText("Zone A, rack R2");
    const buttons = screen.getAllByRole("button", { name: /Print labels/ });
    const secondRackDisabled = buttons[1].hasAttribute("disabled");
    expect(secondRackDisabled).toBe(true);
    mocks.rows.mockReturnValue({ data: null, error: { message: "boom" } });
    fireEvent.change(screen.getByLabelText("Store"), { target: { value: "B2B_RAW" } });
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
  });
});
