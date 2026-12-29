import { describe, expect, it } from "vitest";
import {
  FloorFormatError, floorErrorMessage, itemPills, itemState, itemStatusText, layoutSlips, matchesFilter, nextJobs, nextTableJob,
  nextStep, orderTiming, ordersForExtra, parseBoard, roleActions, sortOrders, soundsBetween,
  type FloorBoard, type FloorItem, type FloorOrder, type StoreRequest,
} from "../packingFloor";

const NOW = Date.parse("2026-12-24T10:00:00+05:30");
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const request = (over: Partial<StoreRequest> = {}): StoreRequest => ({
  store: "RGS", status: "requested", requested_at: at(-20), promised_at: null, ready_at: null, collected_at: null, note: null, ...over,
});
const item = (over: Partial<FloorItem> = {}): FloorItem => ({
  id: "i1", product_id: "p1", name: "Gift box", image_url: null, quantity: 10, pack_size: null, customisation: null,
  bom_sent_at: at(-20), made_qty: 0, sent_qty: 0, requests: [], components: [], ...over,
});
const order = (over: Partial<FloorOrder> = {}): FloorOrder => ({
  id: "o1", order_number: "SO-1", source: "b2b", priority: false, due_at: at(240), due_time_set: true, entered_at: at(-60),
  accepted_at: at(-50), closed_at: null, closed_reason: null, items: [item()], ...over,
});
const board = (orders: FloorOrder[], over: Partial<FloorBoard> = {}): FloorBoard => ({
  server_now: at(0), emergency_minutes: 30, in_charge: null, can: { manage: true, floor: true, RGS: true, "3PGS": true },
  orders, tables: [], extra: [], today: [], ...over,
});

describe("a store promise", () => {
  it("never invents a time", () => {
    const text = (...requests: StoreRequest[]) => itemStatusText(order(), item({ requests }), "waiting", NOW, []);
    const undated = request({ status: "promised" });
    expect(text(undated)).toBe("Waiting, RGS promised, no time given");
    expect(text(undated, request({ store: "3PGS", status: "promised", promised_at: at(30) }))).toBe("Waiting, 3PGS at 10:30");
  });
});

describe("item state", () => {
  it.each([
    ["new", { accepted_at: null }, { bom_sent_at: null }],
    ["bom_not_sent", {}, { bom_sent_at: null }],
    ["waiting", {}, { requests: [request()] }],
    ["blocked", {}, { requests: [request({ status: "unavailable" }), request({ store: "3PGS" })] }],
    ["pickup", {}, { requests: [request({ status: "ready" }), request({ store: "3PGS", status: "unavailable" })] }],
    ["start", {}, { requests: [request({ status: "collected" })] }],
    ["making", {}, { made_qty: 4 }],
    ["ready", {}, { made_qty: 10 }],
    ["sent", {}, { made_qty: 10, sent_qty: 10 }],
  ] as const)("is %s", (expected, orderOver, itemOver) => {
    expect(itemState(order(orderOver), item(itemOver as Partial<FloorItem>))).toBe(expected);
  });

  it("names the store that broke its promise", () => {
    const late = item({ requests: [request({ store: "3PGS", status: "promised", promised_at: at(-12) })] });
    expect(itemStatusText(order(), late, "waiting", NOW, [])).toBe("3PGS is 12 min late");
  });

  it("does not claim a store was asked when the BOM needed nothing from it", () => {
    expect(itemPills(item({ requests: [request()] })).map((p) => p.text)).toEqual(["sent", "asked", "not needed"]);
  });
});

describe("dispatch timing", () => {
  it("turns to emergency exactly at the configured minutes", () => {
    expect(orderTiming(order({ due_at: at(31) }), NOW, 30).emergency).toBe(false);
    expect(orderTiming(order({ due_at: at(30) }), NOW, 30).emergency).toBe(true);
  });

  it("uses the factory day, not the UTC day, for the red border", () => {
    expect(orderTiming(order({ due_at: "2026-12-24T23:50:00+05:30" }), NOW, 30).today).toBe(true);
    expect(orderTiming(order({ due_at: "2026-12-25T00:10:00+05:30" }), NOW, 30).today).toBe(false);
  });

  it("never shows an assumed time as a promise, and closed orders raise no alarm", () => {
    expect(orderTiming(order({ due_time_set: false }), NOW, 30)).toMatchObject({ big: "24 Dec", small: "Today" });
    expect(orderTiming(order({ due_at: at(-60), closed_at: at(-5), closed_reason: "completed" }), NOW, 30)).toMatchObject({ emergency: false, overdue: false, today: false });
  });

  it("sorts emergency, priority, earliest, then closed", () => {
    const sorted = sortOrders([
      order({ id: "closed", closed_at: at(-1), closed_reason: "completed", due_at: at(-90) }), order({ id: "early", due_at: at(60) }),
      order({ id: "priority", priority: true, due_at: at(600) }), order({ id: "late", due_at: at(-5) }),
    ], NOW, 30);
    expect(sorted.map((o) => o.id)).toEqual(["late", "priority", "early", "closed"]);
  });
});

describe("wall layout", () => {
  const size = { column: 916, head: 118, band: 164, gap: 12 };
  it("shows every product once and never overflows a column", () => {
    const orders = [1, 3, 9, 2, 0, 4].map((count, n) => order({ id: `o${n}`, items: Array.from({ length: count }, (_, i) => item({ id: `${n}-${i}` })) }));
    const columns = layoutSlips(orders, size);
    const shown = columns.flat().flatMap((slip) => slip.items.map((i) => i.id));
    expect(shown).toEqual(orders.flatMap((o) => o.items.map((i) => i.id)));
    expect(columns.flat().filter((s) => s.order.id === "o2").map((s) => `${s.part}/${s.parts}`)).toEqual(["1/3", "2/3", "3/3"]);
    for (const column of columns) {
      const height = column.reduce((sum, s) => sum + size.head + size.band * Math.max(1, s.items.length), size.gap * (column.length - 1));
      expect(height).toBeLessThanOrEqual(size.column);
    }
  });
});

describe("work without a head", () => {
  it("puts collection first and gives a table only work whose material is in", () => {
    const one = board([order({ items: [
      item({ id: "blocked", requests: [request({ status: "unavailable" })] }), item({ id: "start" }),
      item({ id: "pickup", requests: [request({ status: "ready" })] }), item({ id: "wait", requests: [request()] }),
    ] })], { tables: [{ code: "T1", label: "Table 1", order_item_id: null, assigned_at: null }] });
    expect(nextJobs(one, NOW).map((j) => j.item.id)).toEqual(["pickup", "start", "blocked"]);
    expect(nextTableJob(one, NOW)?.item.id).toBe("start");
    expect(nextTableJob(one, NOW, 1)).toBeUndefined();
  });

  it("offers extra stock only to open orders with a balance of the same product", () => {
    const lot = { id: "x", product_id: "p1", name: "Gift box", image_url: null, quantity_left: 5, quantity_built: 5, location: null, built_at: at(-9) };
    const orders = [order({ id: "yes" }), order({ id: "full", items: [item({ made_qty: 10 })] }), order({ id: "other", items: [item({ product_id: "p2" })] })];
    expect(ordersForExtra(board(orders), lot).map((o) => o.id)).toEqual(["yes"]);
  });

  it("counts unaccepted orders as BOM not sent and leaves closed ones out", () => {
    const fresh = order({ accepted_at: null, items: [item({ bom_sent_at: null })] });
    expect(matchesFilter(fresh, "bom", NOW, 30)).toBe(true);
    expect(matchesFilter({ ...fresh, closed_at: at(-1), closed_reason: "cancelled" }, "bom", NOW, 30)).toBe(false);
  });
});

describe("buzzer", () => {
  const before = board([order({ items: [item({ requests: [request()] })] })]);
  it("is silent on the first reading and when nothing changed", () => {
    expect(soundsBetween(null, before, NOW, NOW)).toEqual([]);
    expect(soundsBetween(before, before, NOW, NOW)).toEqual([]);
  });
  it("sounds for ready material, a new order, a cancellation and a new emergency, most urgent first", () => {
    const after = board([
      order({ items: [item({ requests: [request({ status: "ready" })] })] }), order({ id: "o2" }),
    ]);
    expect(soundsBetween(before, after, NOW, NOW)).toEqual(["ready", "order"]);
    expect(soundsBetween(before, before, NOW + 211 * 60_000, NOW)).toEqual(["alarm"]);
    expect(soundsBetween(before, board([order({ closed_at: at(0), closed_reason: "cancelled" })]), NOW, NOW)).toEqual(["cancelled"]);
  });
});

describe("answers from Core", () => {
  it("treats a malformed answer as an error, not an empty wall", () => {
    expect(() => parseBoard(null)).toThrow(FloorFormatError);
    expect(() => parseBoard({ ...board([]), orders: undefined })).toThrow(FloorFormatError);
    expect(parseBoard(board([])).orders).toEqual([]);
    expect(() => parseBoard({ ...board([]), orders: [{ id: "o1" }] })).toThrow(FloorFormatError);
    expect(() => parseBoard({ ...board([]), orders: [{ ...order(), items: [{ id: "i1", requests: [] }] }] })).toThrow(FloorFormatError);
    expect(parseBoard(board([order({ items: [] }), order()])).orders).toHaveLength(2);
  });
  it("says plainly when the database release is missing or a role is refused", () => {
    expect(floorErrorMessage({ code: "PGRST202", message: "x" })).toMatch(/not switched on/);
    expect(floorErrorMessage({ code: "42501", message: "PACKING_FLOOR_ROLE_REQUIRED" })).toBe("Your role cannot do this.");
  });
});

describe("next step on a slip", () => {
  const next = (orderOver: Partial<FloorOrder>, ...items: Partial<FloorItem>[]) => nextStep(order({ ...orderOver, items: items.map((i, n) => item({ id: `i${n}`, ...i })) }));

  it("names who acts and what they do", () => {
    expect(next({ accepted_at: null }, { bom_sent_at: null })?.text).toBe("Head: accept on the phone");
    expect(next({}, { bom_sent_at: null })?.text).toBe("Head: send the BOM");
    expect(next({}, { requests: [request({ status: "ready" })] })?.text).toBe("Runner: go to RGS");
    expect(next({}, { requests: [request({ store: "3PGS", status: "unavailable" })] })?.text).toBe("Head: chase 3PGS");
    expect(next({}, { requests: [request()] })?.text).toBe("Wait for RGS");
    expect(next({}, { made_qty: 10 })?.text).toBe("Packers: send to Dispatch");
  });

  it("puts collectable material ahead of a line that is only waiting", () => {
    expect(next({}, { requests: [request()] }, { requests: [request({ store: "3PGS", status: "ready" })] })?.text).toBe("Runner: go to 3PGS");
  });

  it("sends the runner once for every store that is ready", () => {
    expect(next({}, { requests: [request({ status: "ready" })] }, { requests: [request({ store: "3PGS", status: "ready" })] })?.text).toBe("Runner: go to RGS and 3PGS");
  });

  it("is silent for a closed slip and says so when everything has left", () => {
    expect(next({ closed_at: at(-1), closed_reason: "completed" }, {})).toBeNull();
    expect(next({}, { made_qty: 10, sent_qty: 10 })?.text).toBe("All sent");
  });
});

describe("one action for each role", () => {
  it("takes the most urgent order for each role", () => {
    const actions = roleActions(board([
      order({ id: "later", order_number: "SO-9", due_at: at(600), items: [item({ id: "a", bom_sent_at: null })] }),
      order({ id: "soon", order_number: "SO-2", due_at: at(60), items: [item({ id: "b", bom_sent_at: null }), item({ id: "c", name: "Assiyah", requests: [request({ status: "ready" })] })] }),
    ], { tables: [{ code: "T1", label: "Table 1", order_item_id: null, assigned_at: null }] }), NOW);
    expect(actions.map((a) => [a.role, a.text])).toEqual([
      ["Department head", "Send the BOM for SO-2"],
      ["Runner", "Collect SO-2 from RGS"],
      ["Packers", "Nothing ready to pack"],
    ]);
    expect(actions[0].detail).toBe("1 more order waiting on you");
  });

  it("sends a free table to the next job, and never leaves a role blank", () => {
    const actions = roleActions(board([order({ order_number: "SO-3", items: [item({ name: "Tin box", requests: [request({ status: "collected" })] })] })],
      { tables: [{ code: "T2", label: "Table 2", order_item_id: null, assigned_at: null }] }), NOW);
    expect(actions.map((a) => a.text)).toEqual(["Nothing waiting on you", "Nothing to collect", "Table 2: start SO-3"]);
    expect(actions[2].detail).toBe("Tin box");
  });
});
