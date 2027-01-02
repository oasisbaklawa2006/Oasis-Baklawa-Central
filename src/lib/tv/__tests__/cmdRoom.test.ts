import { describe, expect, it } from "vitest";
import type { FloorBoard, FloorItem, FloorOrder } from "@/lib/packingFloor/packingFloor";
import { cmdSummary, departmentLines } from "../cmdRoom";

const NOW = Date.parse("2027-01-05T08:00:00Z");
const item = (over: Partial<FloorItem> = {}): FloorItem => ({
  id: "i1", product_id: null, name: "Box", image_url: null, quantity: 2, pack_size: null, customisation: null,
  bom_sent_at: null, made_qty: 0, sent_qty: 0, requests: [], components: [], ...over,
});
const order = (over: Partial<FloorOrder> = {}): FloorOrder => ({
  id: "o1", order_number: "SO-1", source: "b2b", priority: false, due_at: "2027-01-05T12:00:00Z", due_time_set: false,
  entered_at: "2027-01-05T03:00:00Z", accepted_at: null, closed_at: null, closed_reason: null, items: [item()], ...over,
});
const board = (orders: FloorOrder[]): FloorBoard => ({
  server_now: new Date(NOW).toISOString(), emergency_minutes: 60, in_charge: null,
  can: { manage: false, floor: false, RGS: false, "3PGS": false }, orders, tables: [], extra: [], today: [],
});
const unavailable = { store: "3PGS" as const, status: "unavailable" as const, requested_at: "2027-01-05T04:00:00Z", promised_at: null, ready_at: null, collected_at: null, note: null };

describe("cmdSummary", () => {
  it("counts what is due, gone, blocked and overdue", () => {
    const summary = cmdSummary(board([
      order(),
      order({ id: "o2", order_number: "SO-2", closed_at: "2027-01-05T05:00:00Z", closed_reason: "completed" }),
      order({ id: "o3", order_number: "SO-3", items: [item({ id: "i3", requests: [unavailable] })] }),
      order({ id: "o4", order_number: "SO-4", due_at: "2027-01-03T12:00:00Z", entered_at: "2027-01-02T03:00:00Z" }),
      order({ id: "o5", order_number: "SO-5", closed_at: "2027-01-05T05:00:00Z", closed_reason: "cancelled" }),
    ]), NOW);
    expect(summary).toMatchObject({ dueToday: 3, sentToday: 1, blocked: 1, overdue: 1, newToday: 3 });
    expect(summary.due.map((row) => row.number).sort()).toEqual(["SO-1", "SO-3", "SO-4"]);
    expect(summary.attention.map((a) => a.waitingOn)).toEqual(["3PGS", "Packing"]);
  });
});

describe("departmentLines", () => {
  it("counts jobs finished today against those plus the open ones", () => {
    const job = { canonical_department: "BAKERY", priority: "normal", completed_at: null };
    const bakery = departmentLines([
      { ...job, status: "pending", priority: "urgent" },
      { ...job, status: "completed", completed_at: "2027-01-05T06:00:00Z" },
      { ...job, status: "completed", completed_at: "2027-01-03T06:00:00Z" },
    ], NOW).find((line) => line.key === "BAKERY");
    expect(bakery).toMatchObject({ done: 1, total: 2, urgent: 1 });
  });
});
