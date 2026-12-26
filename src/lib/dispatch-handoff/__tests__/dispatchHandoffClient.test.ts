import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), rows: {} as Record<string, unknown[]> }));
vi.mock("@/lib/dispatchGovernedRpc", () => ({
  dispatchGovernedRpc: { rpc: h.rpc },
  dispatchDb: {
    from: (table: string) => {
      const result = Promise.resolve({ data: new Map(Object.entries(h.rows)).get(table) ?? [], error: null });
      const query = Object.assign(result, { select: () => query, eq: () => query, order: () => query, limit: () => query });
      return query;
    },
  },
}));

import { factoryOrderLineReference } from "@/lib/rgs/factoryOrderLineage";
import { handOverToDispatch, loadOpenConsignments, packsForQuantity, quantityToHandOver, receiveHandoff, type Handoff, type OpenConsignment } from "../dispatchHandoffClient";

const conversion = { conversion_status: "CONFIRMED", commercial_quantity: 10, primary_pack_count: 20 };
const line = { id: "l1", order_item_id: "i1", product_code: "SKU", uom: "KG", selected_qty: 10, accepted_ready_qty: 0, product: { name: "Pista" } };
const handoff = (over: Partial<Handoff> = {}, accepted = 0): Handoff => ({
  id: "h1", handoff_number: "HO-1", source_department: "RGS", status: "declared_ready", issued_by: "store",
  lines: [{ id: "hl1", order_item_id: "i1", product_code: "SKU", batch_lot: "B1", uom: "KG", declared_qty: 4, physically_received_qty: 0, accepted_qty: accepted, held_qty: 0, rejected_qty: 0 }],
  ...over,
});
const consignment = (over: Partial<OpenConsignment> = {}): OpenConsignment => ({
  id: "c1", consignment_number: "DC-01", status: "draft", order_id: "o1", order: null, lines: [line], handoffs: [], ...over,
});
const calls = () => h.rpc.mock.calls as [string, Record<string, unknown>][];

beforeEach(() => {
  h.rpc.mockReset().mockResolvedValue({ data: {}, error: null });
  h.rows = {
    inventory_reservations: [{ id: "r1", demand_reference: factoryOrderLineReference("i1"), reserved_qty: 20, order_conversion_v1: conversion }],
    rgs_issue_events: [{ id: "e1", issued_qty: 20, status: "issued", reservation: { demand_reference: factoryOrderLineReference("i1"), order_conversion_v1: conversion } }],
  };
});

describe("handing goods to Dispatch", () => {
  it("counts out what is already accepted or on its way", () => {
    expect(quantityToHandOver(consignment(), line)).toBe(10);
    expect(quantityToHandOver(consignment({ handoffs: [handoff()] }), line)).toBe(6);
    expect(quantityToHandOver(consignment({ handoffs: [handoff({ status: "rejected" })] }), line)).toBe(10);
    expect(quantityToHandOver(consignment({ handoffs: [handoff({}, 4)] }), { ...line, accepted_ready_qty: 4 })).toBe(6);
  });

  it("converts order units to sealed packs, never rounding down", () => {
    expect(packsForQuantity(10, conversion)).toBe(20);
    expect(packsForQuantity(0.3, conversion)).toBe(1);
    expect(packsForQuantity(3, null)).toBe(3);
  });

  it("takes the packs out of stock before declaring the goods, with ids that repeat on a retry", async () => {
    await handOverToDispatch(consignment(), { i1: "B1" });
    await handOverToDispatch(consignment(), { i1: "B1" });
    expect(calls().map(([fn]) => fn)).toEqual(["issue_rgs_stock", "declare_b2b_dispatch_source_handoff", "issue_rgs_stock", "declare_b2b_dispatch_source_handoff"]);
    expect(calls()[0][1]).toMatchObject({ p_reservation_id: "r1", p_issue_qty: 20 });
    expect(calls()[1][1]).toMatchObject({ p_lines: [{ order_item_id: "i1", declared_qty: 10, batch_lot: "B1" }] });
    expect(calls()[2][1].p_correlation_id).toBe(calls()[0][1].p_correlation_id);
  });

  it("does not declare the goods when stock could not be taken", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: "Not enough stock" } });
    await expect(handOverToDispatch(consignment(), {})).rejects.toThrow("Not enough stock");
    expect(calls()).toHaveLength(1);
  });

  it("does nothing when everything was handed over", async () => {
    await expect(handOverToDispatch(consignment({ lines: [{ ...line, accepted_ready_qty: 10 }] }), {})).rejects.toThrow(/already been handed over/);
    expect(calls()).toHaveLength(0);
  });
});

describe("receiving at Dispatch", () => {
  it("records the count, accepts what was not refused, then closes the store's issue", async () => {
    await receiveHandoff(consignment(), handoff(), [{ order_item_id: "i1", received: 4, rejected: 1 }]);
    expect(calls().map(([fn]) => fn)).toEqual(["record_b2b_dispatch_handoff_receipt", "accept_b2b_dispatch_handoff", "acknowledge_rgs_issue"]);
    expect(calls()[1][1]).toMatchObject({ p_lines: [{ order_item_id: "i1", accepted_qty: 3, held_qty: 0, rejected_qty: 1 }] });
    expect(calls()[2][1]).toMatchObject({ p_issue_id: "e1", p_acknowledged_qty: 8 });
  });

  it("stops when the count is refused, for example for the person who handed over", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: "declaring source actor cannot receive" } });
    await expect(receiveHandoff(consignment(), handoff(), [{ order_item_id: "i1", received: 4, rejected: 0 }])).rejects.toThrow(/can't also receive/);
    expect(calls()).toHaveLength(1);
  });

  it("lists only shipments that are still open", async () => {
    h.rows.b2b_dispatch_consignments = [consignment(), consignment({ id: "c2", status: "delivered" })];
    await expect(loadOpenConsignments()).resolves.toHaveLength(1);
  });
});
