import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  drafts: new Map<string, unknown[]>(),
  products: { data: [] as unknown[] | null, error: null as { message: string } | null },
  rpc: vi.fn(async (_name: string, _args: unknown) => ({ data: { ok: true }, error: null })),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({ order: async () => ({ data: state.drafts.get(table) ?? [], error: null }) }),
        in: async () => state.products,
      }),
    }),
    rpc: state.rpc,
  },
}));

import ApprovalInbox from "../ApprovalInbox";

const draft = (id: string, payload: Record<string, unknown>) => ({
  id,
  operation: "create",
  status: "pending_approval",
  submitted_at: null,
  target_record_id: null,
  payload,
});

async function openTab(name: RegExp) {
  render(<ApprovalInbox />);
  fireEvent.mouseDown(await screen.findByRole("tab", { name }), { button: 0 });
  return within(await screen.findByRole("tabpanel"));
}

afterEach(() => {
  cleanup();
  state.drafts.clear();
  state.products = { data: [], error: null };
});

describe("ApprovalInbox price and MOQ review", () => {
  it("shows the product, selling unit and GST a price approval will make live", async () => {
    state.products = { data: [{ id: "p-1", name: "Sample Box", sku: "SKU-1" }], error: null };
    state.drafts.set("catalogue_pricing_drafts", [
      draft("d1", {
        product_id: "p-1", price_channel: "b2b", price_type: "fixed_price", calculated_price: 450,
        currency: "INR", uom: "box", gst_rate: 5, tax_inclusive: false, valid_from: "2027-01-01",
      }),
    ]);
    const panel = await openTab(/pricing drafts/i);
    expect(await panel.findByText("Sample Box")).toBeTruthy();
    expect(panel.getByText("SKU-1")).toBeTruthy();
    expect(panel.getByText("450 INR per box")).toBeTruthy();
    expect(panel.getByText("5% GST extra")).toBeTruthy();
    expect(panel.getByText("From 2027-01-01")).toBeTruthy();
  });

  it("does not call GST extra when the draft leaves inclusion out", async () => {
    state.drafts.set("catalogue_pricing_drafts", [
      draft("d4", { product_id: "p-1", price_channel: "b2b", calculated_price: 10, uom: "kg", gst_rate: 5 }),
    ]);
    const panel = await openTab(/pricing drafts/i);
    expect(await panel.findByText("5% GST, included or extra not stated")).toBeTruthy();
  });

  it("shows the order step and the full-carton rule of an MOQ", async () => {
    state.products = { data: [{ id: "p-1", name: "Sample Box", sku: "SKU-1" }], error: null };
    state.drafts.set("catalogue_moq_drafts", [
      draft("d2", {
        product_id: "p-1", channel: "b2b", moq_applicable: true, moq_value: 12, moq_uom: "box",
        increment_value: 12, increment_uom: "box", min_carton_qty: 12,
      }),
    ]);
    const panel = await openTab(/moq drafts/i);
    expect(await panel.findByText("Sample Box")).toBeTruthy();
    expect(panel.getByText("12 box")).toBeTruthy();
    expect(panel.getByText("In steps of 12 box")).toBeTruthy();
    expect(panel.getByText("Full cartons of 12 only")).toBeTruthy();
  });

  it("keeps the drafts and the product ID when names cannot be loaded", async () => {
    state.products = { data: null, error: { message: "down" } };
    state.drafts.set("catalogue_pricing_drafts", [
      draft("d3", { product_id: "p-9", price_channel: "b2b", price_type: "fixed_price", calculated_price: 10 }),
    ]);
    const panel = await openTab(/pricing drafts/i);
    expect(await panel.findByText("p-9")).toBeTruthy();
    expect(panel.getByText("10 INR, no unit")).toBeTruthy();
    expect(panel.getByText("GST not set")).toBeTruthy();
  });
});

describe("ApprovalInbox approve all from the menu upload", () => {
  it("approves only the upload's drafts, after one confirmation", async () => {
    state.drafts.set("catalogue_pricing_drafts", [
      draft("up-1", { product_id: "p-1", calculated_price: 10, notes: "From menu import" }),
      draft("old-1", { product_id: "p-2", calculated_price: 20 }),
    ]);
    const panel = await openTab(/pricing drafts/i);
    fireEvent.click(await panel.findByRole("button", { name: "Approve all 1 from the menu upload" }));
    expect(state.rpc).not.toHaveBeenCalled();
    fireEvent.click(panel.getByRole("button", { name: "Yes, approve 1" }));
    await waitFor(() => expect(state.rpc).toHaveBeenCalled());
    const approved = state.rpc.mock.calls.map(([, args]) => JSON.stringify(args));
    expect(approved).toHaveLength(1);
    expect(approved[0]).toContain("up-1");
  });
});
