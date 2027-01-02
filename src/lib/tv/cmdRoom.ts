import { isSameFactoryDay, itemState, orderTiming, sortOrders, type FloorBoard, type FloorOrder, type ItemState, type SourceChannel } from "@/lib/packingFloor/packingFloor";

/** The CMD room wall: one day at a glance, derived from the packing board and the production jobs. No customer names. */
export type DueState = "Sent" | "Ready" | "Blocked" | "Packing" | "Making";
export interface DueRow { id: string; number: string; source: SourceChannel; when: string; late: boolean; state: DueState }
export interface Attention { key: string; title: string; detail: string; waitingOn: string | null }

export interface CmdSummary { newToday: number; dueToday: number; sentToday: number; blocked: number; overdue: number; due: DueRow[]; attention: Attention[] }

function orderState(states: ItemState[]): DueState {
  if (states.length > 0 && states.every((s) => s === "sent")) return "Sent";
  if (states.includes("blocked")) return "Blocked";
  if (states.length > 0 && states.every((s) => s === "ready" || s === "sent")) return "Ready";
  if (states.some((s) => s === "making" || s === "start" || s === "ready")) return "Packing";
  return "Making";
}

const states = (order: FloorOrder) => order.items.map((item) => itemState(order, item));

export function cmdSummary(board: FloorBoard, now: number): CmdSummary {
  const live = board.orders.filter((o) => o.closed_reason !== "cancelled");
  const open = sortOrders(live.filter((o) => !o.closed_at), now, board.emergency_minutes);
  const overdue = open.filter((o) => o.due_at && !isSameFactoryDay(o.due_at, now) && Date.parse(o.due_at) < now);
  const dueToday = live.filter((o) => o.due_at && isSameFactoryDay(o.due_at, now));
  const gone = (o: FloorOrder) => o.closed_reason === "completed" || orderState(states(o)) === "Sent";

  const due: DueRow[] = [...overdue, ...dueToday.filter((o) => !gone(o))].map((order) => ({
    id: order.id, number: order.order_number, source: order.source,
    when: orderTiming(order, now, board.emergency_minutes).left,
    late: orderTiming(order, now, board.emergency_minutes).overdue,
    state: orderState(states(order)),
  }));

  const attention: Attention[] = open.flatMap((order) =>
    order.items.filter((item) => itemState(order, item) === "blocked").map((item) => {
      const stores = item.requests.filter((r) => r.status === "unavailable").map((r) => r.store).join(" and ");
      return { key: item.id, title: `${order.order_number}: ${item.name}`, detail: `Material not available at ${stores}.`, waitingOn: stores };
    }),
  );
  for (const order of overdue) {
    attention.push({ key: `late-${order.id}`, title: `${order.order_number} is overdue`, detail: orderTiming(order, now, board.emergency_minutes).left, waitingOn: null });
  }

  return {
    newToday: live.filter((o) => isSameFactoryDay(o.entered_at, now)).length,
    dueToday: dueToday.length,
    sentToday: dueToday.filter(gone).length,
    blocked: open.filter((o) => states(o).includes("blocked")).length,
    overdue: overdue.length,
    due, attention,
  };
}

export const CMD_DEPARTMENTS: { key: string; label: string }[] = [
  { key: "ARABIC_SWEETS", label: "Arabic Sweets" },
  { key: "BAKERY", label: "Bakery" },
  { key: "CHOCOLATES_CONFECTIONERY", label: "Chocolate" },
  { key: "FUSION_SWEETS", label: "Fusion Sweets" },
  { key: "SEASONED_NUTS_MIXES", label: "Nuts and mixes" },
];
export const CMD_OPEN_STATUSES = ["pending", "accepted", "in_production", "paused"];

export interface JobRow { canonical_department: string | null; status: string | null; priority: string | null; completed_at: string | null }
export interface DepartmentLine { key: string; label: string; done: number; total: number; urgent: number }

/** Jobs finished today against those plus everything still open. */
export function departmentLines(jobs: JobRow[], now: number): DepartmentLine[] {
  return CMD_DEPARTMENTS.map(({ key, label }) => {
    const mine = jobs.filter((j) => j.canonical_department === key);
    const open = mine.filter((j) => CMD_OPEN_STATUSES.includes(j.status ?? ""));
    const done = mine.filter((j) => j.status === "completed" && j.completed_at && isSameFactoryDay(j.completed_at, now)).length;
    return { key, label, done, total: done + open.length, urgent: open.filter((j) => j.priority === "urgent" || j.priority === "red").length };
  });
}
