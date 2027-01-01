/**
 * Packing and Assembly wall: types and rules shared by the TV (/tv/packing) and the phone and desktop app
 * (/packing-floor). Core (`packing_floor_board_v1`) owns the data; everything here is derived from one board reading.
 */

export type StoreCode = "RGS" | "3PGS";
export type RequestStatus = "requested" | "promised" | "ready" | "unavailable" | "collected";
export type SourceChannel = "d2c" | "corporate" | "wedding" | "b2b" | "outlet";

export interface StoreRequest {
  store: StoreCode;
  status: RequestStatus;
  requested_at: string;
  promised_at: string | null;
  ready_at: string | null;
  collected_at: string | null;
  note: string | null;
}

export interface FloorItem {
  id: string;
  product_id: string | null;
  name: string;
  image_url: string | null;
  quantity: number;
  pack_size: string | null;
  customisation: string | null;
  bom_sent_at: string | null;
  made_qty: number;
  sent_qty: number;
  requests: StoreRequest[];
  components: { name: string | null; quantity: number; store: StoreCode | null }[];
}

export interface FloorOrder {
  id: string;
  order_number: string;
  source: SourceChannel;
  priority: boolean;
  due_at: string | null;
  due_time_set: boolean;
  entered_at: string;
  accepted_at: string | null;
  closed_at: string | null;
  closed_reason: "completed" | "cancelled" | null;
  items: FloorItem[];
}

export interface FloorTable {
  code: string;
  label: string;
  order_item_id: string | null;
  assigned_at: string | null;
}

export interface ExtraLot {
  id: string;
  product_id: string;
  name: string;
  image_url: string | null;
  quantity_left: number;
  quantity_built: number;
  location: string | null;
  built_at: string;
}

export interface FloorBoard {
  server_now: string;
  emergency_minutes: number;
  in_charge: { name: string; since: string | null; is_me: boolean } | null;
  can: { manage: boolean; floor: boolean; RGS: boolean; "3PGS": boolean };
  orders: FloorOrder[];
  tables: FloorTable[];
  extra: ExtraLot[];
  today: { name: string; made: number | null; sent: number | null }[];
}

/** The owner's colours. Teal and yellow are darkened or paired with black text so the words stay readable. */
export const SOURCES: Record<SourceChannel, { label: string; from: string; to: string; ink: string }> = {
  d2c: { label: "Online D2C", from: "#F4511E", to: "#FF7A45", ink: "#160600" },
  corporate: { label: "Corporate", from: "#4B2A7B", to: "#6C46A8", ink: "#FFFFFF" },
  wedding: { label: "Wedding", from: "#6A001B", to: "#8F0F2E", ink: "#FFFFFF" },
  b2b: { label: "B2B", from: "#006A61", to: "#00857A", ink: "#FFFFFF" },
  outlet: { label: "Outlet", from: "#D09C00", to: "#EFC22F", ink: "#1A1300" },
};
export const SOURCE_KEYS = Object.keys(SOURCES) as SourceChannel[];

const TIME_ZONE = "Asia/Kolkata";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });
const shortDay = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, day: "numeric", month: "short" });

export const factoryTime = (at: string | number | Date) => clock.format(new Date(at));
export const factoryDay = (at: string | number | Date) => shortDay.format(new Date(at));
export const isSameFactoryDay = (a: string | number | Date, b: string | number | Date) =>
  dayKey.format(new Date(a)) === dayKey.format(new Date(b));

export function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}`;
  return `${Math.floor(minutes / 1440)} days`;
}

/** Quantities may be weights, so keep up to three decimals and drop trailing zeros. */
export const formatQty = (value: number) => String(Math.round(value * 1000) / 1000);

export type ItemState =
  | "new" | "bom_not_sent" | "blocked" | "pickup" | "waiting" | "start" | "making" | "ready" | "sent";

export const itemBalance = (item: FloorItem) => Math.max(0, item.quantity - item.made_qty);

export function itemState(order: FloorOrder, item: FloorItem): ItemState {
  if (item.sent_qty >= item.quantity) return "sent";
  if (item.made_qty >= item.quantity) return "ready";
  if (item.requests.some((r) => r.status === "ready")) return "pickup";
  if (item.requests.some((r) => r.status === "unavailable")) return "blocked";
  if (item.requests.some((r) => r.status !== "collected")) return "waiting";
  if (item.made_qty > 0) return "making";
  if (!item.bom_sent_at) return order.accepted_at ? "bom_not_sent" : "new";
  return "start";
}

export interface Timing {
  overdue: boolean;
  /** Late, or inside the emergency window. The header turns fire red. */
  emergency: boolean;
  /** Due today or already late. The slip gets the bright red border. */
  today: boolean;
  big: string;
  small: string;
  left: string;
}

export function orderTiming(order: FloorOrder, now: number, emergencyMinutes: number): Timing {
  if (!order.due_at) return { overdue: false, emergency: false, today: false, big: "No date", small: "", left: "Set dispatch time" };
  const due = Date.parse(order.due_at);
  const open = !order.closed_at;
  const overdue = open && due < now;
  const today = isSameFactoryDay(due, now);
  const left = due - now;
  return {
    overdue,
    emergency: open && left <= emergencyMinutes * 60_000,
    today: open && (today || overdue),
    // Orders carry a date only. The assumed time is used for alarms but is not shown as a promise.
    big: order.due_time_set ? factoryTime(due) : factoryDay(due),
    small: order.due_time_set ? (today ? "Today" : factoryDay(due)) : today ? "Today" : "",
    left: overdue ? `${formatDuration(-left)} late` : `${formatDuration(left)} left`,
  };
}

export function itemStatusText(order: FloorOrder, item: FloorItem, state: ItemState, now: number, tables: FloorTable[]): string {
  const stores = (status: RequestStatus) => item.requests.filter((r) => r.status === status).map((r) => r.store).join(" and ");
  switch (state) {
    case "new": return "New, accept on phone";
    case "bom_not_sent": return `BOM not sent, ${formatDuration(now - Date.parse(order.entered_at))}`;
    case "blocked": return `Blocked, not available at ${stores("unavailable")}`;
    case "pickup": return `Pick up from ${stores("ready")}`;
    case "waiting": {
      const open = item.requests.filter((r) => r.status === "requested" || r.status === "promised");
      const late = open.find((r) => r.promised_at && Date.parse(r.promised_at) < now);
      if (late) return `${late.store} is ${formatDuration(now - Date.parse(late.promised_at!))} late`;
      const silent = open.find((r) => r.status === "requested");
      if (silent) return `Waiting, ${open.filter((r) => r.status === "requested").map((r) => r.store).join(" and ")} no reply`;
      const dated = open.flatMap((r) => (r.promised_at ? [{ store: r.store, at: r.promised_at }] : []));
      if (!dated.length) return `Waiting, ${open.map((r) => r.store).join(" and ")} promised, no time given`;
      const last = dated.reduce((a, b) => (Date.parse(a.at) > Date.parse(b.at) ? a : b));
      return `Waiting, ${last.store} at ${factoryTime(last.at)}`;
    }
    case "making":
    case "start": {
      const table = tables.find((t) => t.order_item_id === item.id);
      if (table) return `Under process, ${table.label}`;
      return state === "making" ? "Under process" : "Ready to start";
    }
    case "ready": return "Ready, send to Dispatch";
    case "sent": return "Sent to Dispatch";
  }
}

export const requestIsLate = (request: StoreRequest, now: number) =>
  request.status === "promised" && request.promised_at !== null && Date.parse(request.promised_at) < now;

export type PillTone = "ok" | "alert" | "idle" | "wait" | "pickup" | "none";
/** BOM, RGS and 3PGS boxes. "none" means the BOM asked nothing of that store. */
export function itemPills(item: FloorItem): { label: string; tone: PillTone; text: string }[] {
  const store = (code: StoreCode) => {
    const request = item.requests.find((r) => r.store === code);
    if (!request) return { label: code, tone: item.bom_sent_at ? "none" as const : "idle" as const, text: item.bom_sent_at ? "not needed" : "not asked" };
    const map = { requested: ["wait", "asked"], promised: ["wait", "promised"], ready: ["pickup", "ready"], unavailable: ["alert", "not available"], collected: ["ok", "received"] } as const;
    const [tone, text] = map[request.status];
    return { label: code, tone, text };
  };
  return [{ label: "BOM", tone: item.bom_sent_at ? "ok" : "alert", text: item.bom_sent_at ? "sent" : "not sent" }, store("RGS"), store("3PGS")];
}

export type FloorFilter = "all" | "today" | "emergency" | "bom" | "blocked" | "pickup";
export const FLOOR_FILTERS: { key: FloorFilter; label: string; hot?: "red" | "green" }[] = [
  { key: "all", label: "All orders" },
  { key: "today", label: "Due today" },
  { key: "emergency", label: "Emergency", hot: "red" },
  { key: "bom", label: "BOM not sent", hot: "red" },
  { key: "blocked", label: "Blocked", hot: "red" },
  { key: "pickup", label: "Pick up", hot: "green" },
];

export function matchesFilter(order: FloorOrder, filter: FloorFilter, now: number, emergencyMinutes: number): boolean {
  if (filter === "all") return true;
  if (order.closed_at) return false;
  const timing = orderTiming(order, now, emergencyMinutes);
  if (filter === "today") return timing.today;
  if (filter === "emergency") return timing.emergency;
  const states = order.items.map((item) => itemState(order, item));
  if (filter === "bom") return states.some((s) => s === "new" || s === "bom_not_sent");
  return states.includes(filter);
}

/** Emergencies first, then the owner's priority flag, then the earliest dispatch. Closed slips go last. */
export function sortOrders(orders: FloorOrder[], now: number, emergencyMinutes: number): FloorOrder[] {
  const rank = (o: FloorOrder) => (o.closed_at ? 3 : orderTiming(o, now, emergencyMinutes).emergency ? 0 : o.priority ? 1 : 2);
  const due = (o: FloorOrder) => (o.due_at ? Date.parse(o.due_at) : Number.MAX_SAFE_INTEGER);
  return [...orders].sort((a, b) => rank(a) - rank(b) || due(a) - due(b) || Date.parse(a.entered_at) - Date.parse(b.entered_at));
}

/**
 * Fills wall columns top to bottom like slips on a rail. A slip taller than a column is split into parts,
 * so no product is ever cut off at the bottom of the screen.
 */
export interface Slip { order: FloorOrder; items: FloorItem[]; part: number; parts: number }
export function layoutSlips(orders: FloorOrder[], size: { column: number; head: number; band: number; gap: number }): Slip[][] {
  const perColumn = Math.max(1, Math.floor((size.column - size.head) / size.band));
  const columns: Slip[][] = [];
  let used = Infinity;
  for (const order of orders) {
    const parts = Math.max(1, Math.ceil(order.items.length / perColumn));
    for (let part = 0; part < parts; part += 1) {
      const items = order.items.slice(part * perColumn, (part + 1) * perColumn);
      const height = size.head + size.band * Math.max(1, items.length);
      if (used + size.gap + height > size.column) {
        columns.push([]);
        used = -size.gap;
      }
      columns[columns.length - 1].push({ order, items, part: part + 1, parts });
      used += size.gap + height;
    }
  }
  return columns;
}

export interface NextJob { key: string; order: FloorOrder; item: FloorItem; state: ItemState; text: string }
/** What a free pair of hands should do next, so work goes on when the head is away. */
export function nextJobs(board: FloorBoard, now: number): NextJob[] {
  const verb: Partial<Record<ItemState, string>> = {
    pickup: "Collect material", ready: "Send to Dispatch", making: "Finish the balance", start: "Start packing",
    new: "Accept and send the BOM", bom_not_sent: "Send the BOM", blocked: "Solve missing material",
  };
  const order: ItemState[] = ["pickup", "ready", "new", "bom_not_sent", "making", "start", "blocked"];
  return sortOrders(board.orders.filter((o) => !o.closed_at), now, board.emergency_minutes)
    .flatMap((o, position) => o.items.map((item) => ({ o, item, position, state: itemState(o, item) })))
    .filter((j) => verb[j.state])
    .sort((a, b) => a.position - b.position || order.indexOf(a.state) - order.indexOf(b.state))
    .map((j) => ({ key: j.item.id, order: j.o, item: j.item, state: j.state, text: verb[j.state]! }));
}

export interface NextStep { state: ItemState; text: string }
/** Stores named on any of these lines with one of these answers, so one trip collects everything. */
const storesAt = (items: FloorItem[], ...statuses: RequestStatus[]) =>
  [...new Set(items.flatMap((i) => i.requests.filter((r) => statuses.includes(r.status)).map((r) => r.store)))]
    .sort().reverse().join(" and ");
/** The one line at the foot of a slip: who acts next, and what they do. */
export function nextStep(order: FloorOrder): NextStep | null {
  if (order.closed_at) return null;
  const rank: ItemState[] = ["new", "pickup", "bom_not_sent", "ready", "making", "start", "blocked", "waiting"];
  const lines = order.items.map((item) => ({ item, state: itemState(order, item) }))
    .filter((line) => line.state !== "sent")
    .sort((a, b) => rank.indexOf(a.state) - rank.indexOf(b.state));
  if (!lines.length) return order.items.length ? { state: "sent", text: "All sent" } : null;
  const { item, state } = lines[0];
  const open = lines.map((line) => line.item);
  const stores = (...statuses: RequestStatus[]) => storesAt(state === "pickup" ? open : [item], ...statuses);
  const text: Record<ItemState, string> = {
    new: "Head: accept on the phone",
    bom_not_sent: "Head: send the BOM",
    pickup: `Runner: go to ${stores("ready")}`,
    blocked: `Head: chase ${stores("unavailable")}`,
    waiting: `Wait for ${stores("requested", "promised")}`,
    making: "Packers: finish packing",
    start: "Packers: start packing",
    ready: "Packers: send to Dispatch",
    sent: "All sent",
  };
  return { state, text: text[state] };
}

export interface RoleAction { role: "Department head" | "Runner" | "Packers"; text: string; detail: string; busy: boolean }
/** One action for each person, so nobody has to read every slip to know what is theirs. */
export function roleActions(board: FloorBoard, now: number): RoleAction[] {
  const open = sortOrders(board.orders.filter((o) => !o.closed_at), now, board.emergency_minutes);
  const lines = open.flatMap((order) => order.items.map((item) => ({ order, item, state: itemState(order, item) })));
  const action = (role: RoleAction["role"], text: string | null, detail: string, idle: string): RoleAction =>
    ({ role, text: text ?? idle, detail: text ? detail : "", busy: text !== null });

  const headVerbs: Partial<Record<ItemState, string>> = { new: "Accept", bom_not_sent: "Send the BOM for", blocked: "Chase material for" };
  const head = lines.filter((l) => headVerbs[l.state]);
  const others = new Set(head.map((l) => l.order.id)).size - 1;

  const pickup = lines.find((l) => l.state === "pickup");
  const from = pickup ? storesAt(pickup.order.items, "ready") : "";

  const ready = lines.find((l) => l.state === "ready");
  const table = board.tables.find((t) => !t.order_item_id);
  const job = table ? nextTableJob(board, now) : undefined;
  const making = lines.find((l) => l.state === "making");
  const packing = ready ? [`Send ${ready.order.order_number} to Dispatch`, ready.item.name]
    : table && job ? [`${table.label}: start ${job.order.order_number}`, job.item.name]
    : making ? [`Finish ${making.order.order_number}`, making.item.name]
    : null;

  return [
    action("Department head", head.length ? `${headVerbs[head[0].state]!} ${head[0].order.order_number}` : null,
      others > 0 ? `${others} more ${others === 1 ? "order" : "orders"} waiting on you` : "", "Nothing waiting on you"),
    action("Runner", pickup ? `Collect ${pickup.order.order_number} from ${from}` : null, pickup?.item.name ?? "", "Nothing to collect"),
    action("Packers", packing?.[0] ?? null, packing?.[1] ?? "", "Nothing ready to pack"),
  ];
}

/** Work a free table can do: material is in, the balance is open and no table has it yet. */
export function nextTableJob(board: FloorBoard, now: number, skip = 0): NextJob | undefined {
  const busy = new Set(board.tables.map((t) => t.order_item_id));
  return nextJobs(board, now).filter((j) => (j.state === "start" || j.state === "making") && !busy.has(j.item.id))[skip];
}

/** Open orders that can use an extra lot of the same product. */
export const ordersForExtra = (board: FloorBoard, lot: ExtraLot) =>
  board.orders.filter((o) => !o.closed_at && o.items.some((i) => i.product_id === lot.product_id && itemBalance(i) > 0));

export function itemTotals(board: FloorBoard) {
  const totals = new Map<string, { name: string; image_url: string | null; balance: number; orders: number }>();
  for (const order of board.orders.filter((o) => !o.closed_at)) {
    for (const item of order.items) {
      const balance = itemBalance(item);
      if (!balance) continue;
      const key = item.product_id ?? item.name;
      const row = totals.get(key) ?? { name: item.name, image_url: item.image_url, balance: 0, orders: 0 };
      row.balance += balance;
      row.orders += 1;
      totals.set(key, row);
    }
  }
  return [...totals.values()].sort((a, b) => b.balance - a.balance);
}

export type FloorSound = "alarm" | "ready" | "order" | "cancelled";
/** Compares two readings. The first reading makes no sound for things that were already there. */
export function soundsBetween(before: FloorBoard | null, after: FloorBoard, now: number, beforeNow: number): FloorSound[] {
  if (!before) return [];
  const sounds = new Set<FloorSound>();
  const previous = new Map(before.orders.map((o) => [o.id, o]));
  for (const order of after.orders) {
    const old = previous.get(order.id);
    if (!old) {
      if (!order.closed_at) sounds.add("order");
      continue;
    }
    if (order.closed_reason === "cancelled" && old.closed_reason !== "cancelled") sounds.add("cancelled");
    if (order.closed_at) continue;
    if (orderTiming(order, now, after.emergency_minutes).emergency && !orderTiming(old, beforeNow, before.emergency_minutes).emergency) sounds.add("alarm");
    const ready = (o: FloorOrder) => new Set(o.items.flatMap((i) => i.requests.filter((r) => r.status === "ready").map((r) => i.id + r.store)));
    const had = ready(old);
    if ([...ready(order)].some((key) => !had.has(key))) sounds.add("ready");
  }
  return (["alarm", "cancelled", "ready", "order"] as const).filter((s) => sounds.has(s));
}

export const hasUnacceptedOrder = (board: FloorBoard) => board.orders.some((o) => !o.closed_at && !o.accepted_at);

export class FloorFormatError extends Error {}
const readableOrder = (order: FloorOrder | null) => typeof order?.id === "string" && Array.isArray(order.items)
  && order.items.every((item: FloorItem | null) => typeof item?.id === "string" && Array.isArray(item.requests) && Array.isArray(item.components));
/** A malformed reading is an error, never an empty wall. */
export function parseBoard(value: unknown): FloorBoard {
  const board = value as FloorBoard | null;
  if (!board || typeof board !== "object" || !Array.isArray(board.orders) || !Array.isArray(board.tables)
    || !Array.isArray(board.extra) || !Array.isArray(board.today) || typeof board.emergency_minutes !== "number"
    || Number.isNaN(Date.parse(board.server_now)) || !board.can || !board.orders.every(readableOrder)) {
    throw new FloorFormatError("The packing board answer was not understood.");
  }
  return {
    ...board,
    orders: board.orders.map((o) => ({ ...o, source: SOURCE_KEYS.includes(o.source) ? o.source : "b2b" })),
  };
}

const MESSAGES: Record<string, string> = {
  PACKING_FLOOR_ROLE_REQUIRED: "Your role cannot do this.",
  PACKING_FLOOR_ORDER_CLOSED: "This order is already closed.",
  PACKING_FLOOR_ORDER_NOT_IN_PRODUCTION: "No order with this number is in production.",
  PACKING_FLOOR_ORDER_ALREADY_ADDED: "This order is already on the board.",
  PACKING_FLOOR_BOM_ALREADY_SENT: "The BOM was already sent.",
  PACKING_FLOOR_NOT_READY_AT_STORE: "The store has not marked this ready yet.",
  PACKING_FLOOR_ALREADY_COLLECTED: "This material was already collected.",
  PACKING_FLOOR_QUANTITY_TOO_HIGH: "That quantity is more than the slip allows.",
  PACKING_FLOOR_QUANTITY_INVALID: "Enter a quantity above zero.",
  PACKING_FLOOR_TIME_INVALID: "Choose a time later than now.",
  PACKING_FLOOR_EXTRA_NOT_FOUND: "That extra stock is no longer there.",
};
type FloorFailure = { message?: string; code?: string } | null;
/** True while Core's packing board migration is not released yet. */
export const boardNotReleased = (error: FloorFailure) => error?.code === "PGRST202" || /could not find the function/i.test(error?.message ?? "");
export function floorErrorMessage(error: FloorFailure, otherwise = "Not saved. Try again."): string {
  const message = error?.message ?? "";
  if (boardNotReleased(error)) return "The packing board is not switched on in the database yet.";
  const key = Object.keys(MESSAGES).find((k) => message.includes(k));
  return key ? MESSAGES[key] : otherwise;
}
