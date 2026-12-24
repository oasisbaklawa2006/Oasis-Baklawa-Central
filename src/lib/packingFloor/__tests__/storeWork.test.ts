import { describe, expect, it } from "vitest";
import { demandRows, expectedArrivals, packingRows, storeCounters } from "../storeWork";
import type { FloorBoard, FloorItem, StoreRequest } from "../packingFloor";
import type { Snapshot } from "@/pages/admin/threePgsCommandCentreModel";

const NOW = Date.parse("2026-12-24T06:30:00Z");
const request = (status: StoreRequest["status"], store: StoreRequest["store"] = "RGS"): StoreRequest =>
  ({ store, status, requested_at: "2026-12-24T06:25:00Z", promised_at: null, ready_at: null, collected_at: null, note: null });
const item = (id: string, requests: StoreRequest[], sent = 0): FloorItem => ({
  id, product_id: null, name: `Item ${id}`, image_url: null, quantity: 10, pack_size: null, customisation: null, bom_sent_at: "2026-12-24T06:00:00Z",
  made_qty: sent, sent_qty: sent, requests, components: [],
});
const board = (items: FloorItem[], closed: string | null = null) => ({
  emergency_minutes: 30, orders: [{
    id: "o1", order_number: "A-1", source: "b2b", priority: false, due_at: "2026-12-24T12:30:00Z", due_time_set: true,
    entered_at: "2026-12-24T01:00:00Z", accepted_at: "2026-12-24T01:10:00Z", closed_at: closed, closed_reason: null, items,
  }],
}) as unknown as FloorBoard;
const one = (items: FloorItem[]) => packingRows(board(items), "RGS", NOW)[0];

describe("packingRows", () => {
  it("shows only what this store still owes", () => {
    expect(packingRows(board([item("a", [request("ready", "3PGS")])]), "RGS", NOW)).toEqual([]);
    expect(packingRows(board([item("a", [request("collected")])]), "RGS", NOW)).toEqual([]);
    expect(packingRows(board([item("a", [request("ready")], 10)]), "RGS", NOW)).toEqual([]);
    expect(packingRows(board([item("a", [request("ready")])], "2026-12-24T06:00:00Z"), "RGS", NOW)).toEqual([]);
  });
  it("names the state of each order", () => {
    expect(one([item("a", [request("ready")])]).status).toBe("READY, WAITING FOR PICK-UP");
    expect(one([item("a", [request("ready")]), item("b", [request("requested")])])).toMatchObject({ status: "PARTIAL", availability: "1 / 2 ready" });
    expect(one([item("a", [request("unavailable")])])).toMatchObject({ status: "NOT AVAILABLE", tone: "late", today: true });
    expect(one([item("a", [request("requested")])]).status).toBe("NEW REQUEST");
  });
  it("leaves the dispatch time empty when the order has no date", () => {
    const undated = board([item("a", [request("ready")])]);
    undated.orders[0].due_at = null;
    expect(packingRows(undated, "RGS", NOW)[0].dispatch).toBe("");
  });
  it("lists only the items the store must supply", () => {
    expect(one([item("a", [request("ready")]), item("b", [request("collected")])]).item).toBe("Item a × 10");
  });
});

const demand = (id: string, sku: string, qty: number, rank: number) => ({ demand_id: id, demand_source_type: "b2b", demand_reference: id, sku, outstanding_qty: qty, priority_rank: rank });
const buy = (id: string, status: string, expected_at: string | null, fulfilled_qty = 0) => ({ id, sku: "BOX", shortage_qty: 50, fulfilled_qty, status, expected_at });
const snapshot = (parts: object) => ({ balances: [], demand: [], procurement: [], ...parts }) as unknown as Snapshot;

describe("3PGS rows", () => {
  it("never promises the same stock to two orders", () => {
    const rows = demandRows(snapshot({ balances: [{ sku: "BOX", available_qty: 25 }], demand: [demand("d1", "BOX", 20, 1), demand("d2", "BOX", 20, 2), demand("d3", "BOX", 20, 3)] }));
    expect(rows.map((r) => [r.availability, r.status])).toEqual([["20 of 20", "IN STOCK"], ["5 of 20", "PARTIAL"], ["0 of 20", "AWAITING STOCK"]]);
    expect(storeCounters(rows)).toEqual({ ready: 1, partial: 1, delayed: 0, active: 3, today: 0 });
  });
  it("lists open purchases, late first, and drops finished ones", () => {
    const rows = expectedArrivals(snapshot({ demand: [demand("d1", "BOX", 20, 1)], procurement: [
      buy("p1", "open", null), buy("p2", "vendor_assigned", "2026-12-25T00:00:00Z"), buy("p3", "partially_received", "2026-12-23T00:00:00Z", 20), buy("p4", "received", null, 50), buy("p5", "cancelled", null),
    ] }), NOW);
    expect(rows.map((r) => [r.key, r.quantity, r.status, r.affects])).toEqual([["p3", 30, "DELAYED", 1], ["p2", 50, "ORDERED", 1], ["p1", 50, "NO VENDOR YET", 1]]);
  });
});
