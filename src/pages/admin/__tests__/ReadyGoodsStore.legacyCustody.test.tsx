import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ReadyGoodsStore from "../ReadyGoodsStore";

const h = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  fake: null as { from: (r: string) => unknown } | null,
  failReservationsAtPage: null as number | null,
  rpc: vi.fn(async (_fn: string, _args: Record<string, unknown>) => ({ data: null as Record<string, unknown> | null, error: null as { message: string } | null })),
}));

vi.mock("@/integrations/supabase/client", async () => {
  const { makeKeysetFakeDb } = await import("@/lib/rgs/__tests__/keysetFakeDb");
  return {
    supabase: {
      from: (relation: string) => {
        if (relation === "b2b_order_availability" || relation === "inventory_stock_balances") {
          const b: Record<string, unknown> = {};
          b.select = () => b; b.eq = () => b; b.maybeSingle = () => Promise.resolve({ data: null, error: null });
          b.order = () => Promise.resolve({ data: [], error: null });
          return b;
        }
        // One fake per test so its per-relation page counter spans the whole load.
        h.fake ??= makeKeysetFakeDb(h.tables, ({ relation: r, index }) =>
          r === "inventory_reservations" && h.failReservationsAtPage === index
            ? { data: null, error: { message: "page timeout" } } : undefined).db;
        return h.fake.from(relation);
      },
    },
  };
});
vi.mock("@/lib/rgsGovernedRpc", () => ({ rgsGovernedRpc: { rpc: (...a: unknown[]) => h.rpc(...(a as [string, Record<string, unknown>])) } }));
vi.mock("@/lib/production-lifecycle", () => ({ productionGovernedRpc: { createShortageDemand: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

// Assert on numbers/booleans rather than passing DOM nodes into expect().
const countOf = (query: () => unknown[]): number => query().length;
const rpcCalls = (fn: string): number => h.rpc.mock.calls.filter(([name]) => name === fn).length;
const allocationIsDisabled = (): boolean =>
  screen.getByRole("button", { name: /Allocate & route shortage/ }).hasAttribute("disabled");

const orderId = "order-1", productId = "product-1";
const line = {
  id: "line-1", order_id: orderId, product_id: productId, quantity: 10, actual_packed_qty: 0, production_status: null, department: null,
  product: { id: productId, name: "Widget", sku: "WIDGET-1", production_department: "FACTORY" },
};
const reservation = (n: number, over: Record<string, unknown> = {}) => ({
  id: `res-${String(n).padStart(5, "0")}`, order_id: orderId, product_id: productId, sku: "WIDGET-1",
  requested_qty: 10, reserved_qty: 4, fulfilled_qty: 0, released_qty: 0, reservation_status: "partially_reserved",
  location_code: "FINISHED_GOODS", demand_reference: null, created_at: `2026-08-01T00:00:${String(n % 60).padStart(2, "0")}.${String(n).padStart(6, "0")}+00:00`, ...over,
});

beforeEach(() => {
  h.rpc.mockImplementation(async (fn, args) => fn === "preview_rgs_order_conversion_v1"
    ? { data: { conversion_status: "CONFIRMED", commercial_quantity: args.p_quantity, commercial_uom: "kg",
      primary_pack_count: args.p_quantity, manufacturing_quantity_kg: args.p_quantity, rounding_variance_kg: 0 }, error: null }
    : { data: null, error: null });
  h.fake = null;
  h.failReservationsAtPage = null;
  h.tables = {
    orders: [{ id: orderId, status: "approved", created_at: "2026-08-01T00:00:00+00:00", company: { business_name: "Acme" } }],
    order_items: [line],
    production_jobs: [], production_rgs_transfers: [], rgs_issue_events: [], inventory_reservations: [],
  };
});
afterEach(() => vi.clearAllMocks());

describe("ReadyGoodsStore governed legacy custody queue", () => {
  it("lists an unresolved legacy reservation separately, never attaches it to the order line, and keeps governed controls", async () => {
    h.tables.inventory_reservations = [reservation(1, { id: "legacy-res-1" })];
    render(<ReadyGoodsStore />);
    const queue = await screen.findByTestId("rgs-legacy-custody-queue");
    await screen.findByText(/Allocation is blocked: an open legacy RGS reservation/);
    expect(countOf(() => within(queue).queryAllByText(/Reservation LEGACY-R/i))).toBeGreaterThan(0);
    expect(countOf(() => within(queue).queryAllByText(/reference missing/))).toBeGreaterThan(0);

    // The sales-order line gets no borrowed reservation and allocation stays blocked.
    expect(countOf(() => screen.queryAllByText("No RGS stock reservation exists yet for this demand."))).toBeGreaterThan(0);
    // A disabled control cannot fire: clicking it must not reach the governed reserve RPC.
    fireEvent.click(screen.getByRole("button", { name: /Allocate & route shortage/ }));
    expect(rpcCalls("reserve_rgs_stock")).toBe(0);
    expect(countOf(() => screen.queryAllByText(/Allocation is blocked: an open legacy RGS reservation/))).toBe(1);

    fireEvent.change(within(queue).getByPlaceholderText("Release qty"), { target: { value: "2" } });
    fireEvent.change(within(queue).getByPlaceholderText("Reason (e.g. order_cancelled)"), { target: { value: "legacy_reconciled" } });
    fireEvent.click(within(queue).getByText("Release"));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("release_rgs_reservation", expect.objectContaining({
      p_reservation_id: "legacy-res-1", p_release_qty: 2, p_reason_code: "legacy_reconciled",
    })));
    expect(h.rpc.mock.calls.some(([fn]) => fn === "reserve_rgs_stock")).toBe(false);
  });

  it("ignores terminal and zero-qty legacy reservations (no queue, no allocation block)", async () => {
    h.tables.inventory_reservations = [
      reservation(1, { id: "t-released", reservation_status: "released", reserved_qty: 0 }),
      reservation(2, { id: "t-fulfilled", reservation_status: "fulfilled", reserved_qty: 3 }),
      reservation(3, { id: "t-cancelled", reservation_status: "cancelled" }),
      reservation(4, { id: "t-expired", reservation_status: "expired" }),
      reservation(5, { id: "z-zero", reserved_qty: 0 }),
    ];
    render(<ReadyGoodsStore />);
    await screen.findByText("Allocate & route shortage");
    await waitFor(() => expect(allocationIsDisabled()).toBe(false));
    expect(countOf(() => screen.queryAllByTestId("rgs-legacy-custody-queue"))).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: /Allocate & route shortage/ }));
    await waitFor(() => expect(rpcCalls("reserve_rgs_stock")).toBe(1));
  });

  it("keeps a pending handover acknowledgement reachable for a legacy reservation that became terminal or zero-qty", async () => {
    h.tables.inventory_reservations = [
      reservation(1, { id: "legacy-fulfilled", reservation_status: "fulfilled", reserved_qty: 0 }),
      reservation(2, { id: "legacy-zero", reserved_qty: 0 }),
    ];
    h.tables.rgs_issue_events = [
      { id: "issue-1", reservation_id: "legacy-fulfilled", product_id: productId, sku: "WIDGET-1", issued_qty: 3, acknowledged_qty: null, status: "issued", destination_type: "b2b", destination_reference: null, source_location: "FINISHED_GOODS", issued_at: "2026-08-02T00:00:00+00:00" },
    ];
    render(<ReadyGoodsStore />);
    const queue = await screen.findByTestId("rgs-legacy-custody-queue");
    expect(countOf(() => within(queue).queryAllByText("Acknowledge handover"))).toBeGreaterThan(0);
    // The terminal reservation exposes no pick/issue/release controls; the other zero-qty one is not listed.
    expect(countOf(() => within(queue).queryAllByText("Release"))).toBe(0);
    expect(countOf(() => within(queue).queryAllByText("Issue stock"))).toBe(0);
    expect(countOf(() => within(queue).queryAllByText(/Reservation LEGACY-/i))).toBe(1);
    fireEvent.click(within(queue).getByText("Acknowledge handover"));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("acknowledge_rgs_issue", expect.objectContaining({ p_issue_id: "issue-1" })));
  });

  const job = (id: string, over: Record<string, unknown> = {}) => ({
    id, order_item_id: null, order_id: orderId, product_id: productId, department: "FACTORY", reservation_id: "legacy-res-1",
    assigned_qty: 6, produced_qty: 6, batch_number: null, priority: "normal", stage: "dispatch", status: "completed",
    created_at: "2026-08-03T00:00:00+00:00", ...over,
  });
  const transfer = (id: string, jobId: string, over: Record<string, unknown> = {}) => ({
    id, job_id: jobId, product_id: productId, quantity: 6, declared_qty: 6, received_qty: null, accepted_qty: null,
    rejected_qty: null, hold_qty: null, status: "in_transit", batch_number: null, rgs_notified: false,
    created_at: "2026-08-04T00:00:00+00:00", ...over,
  });

  it("keeps a legacy production job's transfer receivable outside every demand line", async () => {
    h.tables.inventory_reservations = [reservation(1, { id: "legacy-res-1" })];
    h.tables.production_jobs = [job("legacy-job-1")];
    h.tables.production_rgs_transfers = [transfer("legacy-xfer-1", "legacy-job-1")];
    render(<ReadyGoodsStore />);
    const queue = await screen.findByTestId("rgs-legacy-custody-queue");
    const legacyJob = within(queue).getByTestId("rgs-legacy-job");
    // The job is never attached to the same-SKU demand line.
    expect(countOf(() => screen.queryAllByText("No Production-to-RGS transfer evidence is linked to this demand."))).toBe(1);
    fireEvent.change(within(legacyJob).getByPlaceholderText("Received qty"), { target: { value: "6" } });
    fireEvent.click(within(legacyJob).getByText("Record receipt"));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("record_rgs_receipt", expect.objectContaining({
      p_transfer_id: "legacy-xfer-1", p_received_qty: 6,
    })));
  });

  it("offers governed acceptance for a received legacy transfer even when its reservation is terminal", async () => {
    h.tables.inventory_reservations = [reservation(1, { id: "legacy-res-1", reservation_status: "fulfilled", reserved_qty: 0 })];
    h.tables.production_jobs = [job("legacy-job-1")];
    h.tables.production_rgs_transfers = [transfer("legacy-xfer-1", "legacy-job-1", { status: "received", received_qty: 6 })];
    render(<ReadyGoodsStore />);
    const queue = await screen.findByTestId("rgs-legacy-custody-queue");
    fireEvent.change(within(queue).getByPlaceholderText("Accepted"), { target: { value: "6" } });
    fireEvent.click(within(queue).getByText("Accept into RGS stock"));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("accept_rgs_production_receipt", expect.objectContaining({
      p_transfer_id: "legacy-xfer-1", p_accepted_qty: 6,
    })));
  });

  it("keeps anchored jobs on their exact demand line and out of the legacy queue", async () => {
    h.tables.inventory_reservations = [reservation(1, { id: "anchored-res", demand_reference: "order_item:line-1" })];
    h.tables.production_jobs = [job("anchored-job", { order_item_id: "line-1", reservation_id: "anchored-res" })];
    h.tables.production_rgs_transfers = [transfer("anchored-xfer", "anchored-job")];
    render(<ReadyGoodsStore />);
    await screen.findByText("Record receipt");
    expect(countOf(() => screen.queryAllByTestId("rgs-legacy-job"))).toBe(0);
    expect(countOf(() => screen.queryAllByTestId("rgs-legacy-custody-queue"))).toBe(0);
  });

  it("finds a legacy reservation beyond the old 500-row cap", async () => {
    const rows = Array.from({ length: 619 }, (_, i) => reservation(i, { id: `anchored-${String(i).padStart(5, "0")}`, demand_reference: "order_item:other-line", reservation_status: "released", reserved_qty: 0 }));
    rows.push(reservation(900, { id: "legacy-late", created_at: "2026-08-01T00:01:00.000000+00:00" }));
    h.tables.inventory_reservations = rows.reverse();
    render(<ReadyGoodsStore />);
    const queue = await screen.findByTestId("rgs-legacy-custody-queue");
    expect(countOf(() => within(queue).queryAllByText(/Reservation LEGACY-L/i))).toBeGreaterThan(0);
  });

  it("fails closed: an unreadable later page shows the error and exposes no custody or allocation controls", async () => {
    h.tables.inventory_reservations = Array.from({ length: 600 }, (_, i) => reservation(i, { id: `r-${String(i).padStart(5, "0")}` }));
    h.failReservationsAtPage = 1;
    render(<ReadyGoodsStore />);
    await screen.findByText(/RGS contracts could not be read/);
    expect(countOf(() => screen.queryAllByText(/page timeout/))).toBeGreaterThan(0);
    expect(countOf(() => screen.queryAllByText("Release"))).toBe(0);
    expect(countOf(() => screen.queryAllByText("Allocate & route shortage"))).toBe(0);
    expect(countOf(() => screen.queryAllByTestId("rgs-legacy-custody-queue"))).toBe(0);
  });
});

describe("Core order conversion display", () => {
  it("shows commercial quantity, whole packs, manufacturing kg and variance", async () => {
    h.tables.order_items = [{ ...line, quantity: 2.4 }];
    h.rpc.mockImplementation(async (fn) => ({ data: fn === "preview_rgs_order_conversion_v1" ? {
      conversion_status: "CONFIRMED", commercial_quantity: 2.4, commercial_uom: "kg",
      primary_pack_count: 5, manufacturing_quantity_kg: 2.5, rounding_variance_kg: 0.1,
    } : null, error: null }));
    render(<ReadyGoodsStore />);
    await screen.findByText("2.4 kg");
    expect(screen.queryByText("RGS Packs (Rounded Up)") !== null).toBe(true);
    expect(screen.queryByText("2.5") !== null).toBe(true);
    expect(screen.queryByText("0.1 kg") !== null).toBe(true);
  });

  it("keeps completed demand out of shortages without requesting a conversion", async () => {
    h.tables.order_items = [{ ...line, actual_packed_qty: line.quantity }];
    render(<ReadyGoodsStore />);
    await screen.findByText("No RGS demand matches this queue.");
    fireEvent.click(screen.getByRole("button", { name: "all" }));
    await screen.findByText(/No remaining demand/);
    expect(screen.queryByRole("alert") === null).toBe(true);
    expect(screen.queryByRole("button", { name: /Allocate & route shortage/ }) === null).toBe(true);
    expect(rpcCalls("preview_rgs_order_conversion_v1")).toBe(0);
  });

  it("explains missing product mapping and blocks allocation without a preview", async () => {
    h.tables.order_items = [{ ...line, product_id: null, product: null }];
    render(<ReadyGoodsStore />);
    await screen.findByText(/This order line has no product mapping/);
    expect(screen.queryByText("Product missing") !== null).toBe(true);
    expect(allocationIsDisabled()).toBe(true);
    expect(rpcCalls("preview_rgs_order_conversion_v1")).toBe(0);
    expect(rpcCalls("reserve_rgs_stock")).toBe(0);
  });

  it("blocks allocation when the conversion request rejects", async () => {
    h.rpc.mockImplementation((fn) => fn === "preview_rgs_order_conversion_v1"
      ? Promise.reject(new Error("preview unavailable"))
      : Promise.resolve({ data: null, error: null }));
    render(<ReadyGoodsStore />);
    await screen.findByText(/Core conversion is unavailable/);
    expect(allocationIsDisabled()).toBe(true);
    expect(rpcCalls("reserve_rgs_stock")).toBe(0);
  });

  it("blocks allocation when Core reports a missing pack weight", async () => {
    h.rpc.mockImplementation(async (fn) => ({ data: fn === "preview_rgs_order_conversion_v1" ? {
      conversion_status: "MISSING_PACK_WEIGHT", commercial_quantity: 10, commercial_uom: "kg",
    } : null, error: null }));
    render(<ReadyGoodsStore />);
    await screen.findByText(/Primary pack weight \(kg\) is missing/);
    expect(allocationIsDisabled()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Allocate & route shortage/ }));
    expect(rpcCalls("reserve_rgs_stock")).toBe(0);
  });
});
