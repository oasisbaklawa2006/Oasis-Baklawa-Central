import { supabase } from "@/integrations/supabase/client";

/** Booking of 3PGS stock and packing material. Core owns every rule; these are its only doors for outlets, sales and the 3PGS store. */
interface RpcResult { data: unknown; error: { message?: string } | null }
const db = supabase as unknown as { rpc: (name: string, args?: Record<string, unknown>) => PromiseLike<RpcResult> };

async function call<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message || "Something went wrong. Please try again.");
  return data as T;
}

export interface OutletContext { outlet_code: string | null; outlet_name: string | null; is_sales_booker: boolean; is_store_operator: boolean; can_assign_logins: boolean }
export interface StockItem {
  product_id: string; sku: string; product_name: string; available_qty: number;
  item_kind: ItemKind; supply_type: SupplyType; lead_time_days: number | null; image_url: string | null;
}
export type ItemKind = "packing" | "gift";
export type SupplyType = "limited" | "replenishable";
export interface CatalogueCandidate { product_id: string; sku: string; product_name: string }
export interface Delivery { issue_id: string; qty: number }
export interface Booking {
  reservation_id: string; outlet_code: string; outlet_name: string; product_id: string; sku: string; product_name: string | null;
  requested_qty: number; held_qty: number; sent_qty: number; cancelled_qty: number; waiting_qty: number;
  status: string; booked_at: string; unconfirmed: Delivery[];
  order_number: string | null; dispatch_date: string | null; note: string | null; requirement_status: string | null; expected_at: string | null; is_mine: boolean;
}
export interface OutletLogins { outlets: { code: string; name: string }[]; logins: { user_id: string; email: string; outlet_code: string | null }[] }

export const outletApi = {
  context: () => call<OutletContext>("booking_3pgs_context_v1"),
  items: () => call<StockItem[]>("booking_3pgs_items_v1"),
  bookings: () => call<Booking[]>("list_3pgs_bookings_v1"),
  book: (item: StockItem, qty: number, key: string, details: { orderNumber: string; dispatchDate: string; note: string }) =>
    call("book_3pgs_stock_v1", {
      p_product_id: item.product_id, p_sku: item.sku, p_qty: qty, p_correlation_id: key,
      p_order_number: details.orderNumber.trim(), p_dispatch_date: details.dispatchDate, p_note: details.note.trim() || null,
    }),
  catalogueCandidates: (search: string) => call<CatalogueCandidate[]>("list_3pgs_catalogue_candidates_v1", { p_search: search }),
  saveCatalogueItem: (productId: string, kind: ItemKind, supply: SupplyType, leadDays: number | null) =>
    call("save_3pgs_catalogue_item_v1", { p_product_id: productId, p_item_kind: kind, p_supply_type: supply, p_lead_time_days: leadDays }),
  removeCatalogueItem: (productId: string, sku: string) => call("remove_3pgs_catalogue_item_v1", { p_product_id: productId, p_sku: sku }),
  cancel: (id: string, key: string) => call("cancel_3pgs_booking_v1", { p_reservation_id: id, p_correlation_id: key }),
  hold: (id: string, key: string) => call("hold_3pgs_booking_v1", { p_reservation_id: id, p_correlation_id: key }),
  send: (id: string, qty: number, key: string) => call("send_3pgs_booking_v1", { p_reservation_id: id, p_qty: qty, p_correlation_id: key }),
  confirm: (issueId: string, qty: number, key: string) =>
    call("confirm_3pgs_receipt_v1", { p_issue_id: issueId, p_received_qty: qty, p_correlation_id: key }),
  logins: () => call<OutletLogins>("list_outlet_logins_v1"),
  assign: (userId: string, code: string | null) => call("assign_outlet_login_v1", { p_user_id: userId, p_outlet_code: code }),
};

const OPEN = new Set(["pending", "partially_reserved", "reserved"]);
export const isOpenBooking = (booking: Booking) => OPEN.has(booking.status);

/** A typed quantity, or null when it is not a number the database would take. Zero only where the caller allows it. */
export function parseQty(text: string, { max, allowZero = false }: { max?: number; allowZero?: boolean } = {}): number | null {
  const value = Number(text.trim());
  if (!text.trim() || !Number.isFinite(value) || value < 0 || (!allowZero && value === 0)) return null;
  return max !== undefined && value > max ? null : value;
}

/** What one booking line says about itself, in the order things happen. */
export function bookingSummary(booking: Booking): string {
  const parts = [`Asked ${booking.requested_qty}`];
  if (booking.held_qty > 0) parts.push(`held ${booking.held_qty}`);
  if (booking.waiting_qty > 0) parts.push(`waiting ${booking.waiting_qty}`);
  if (booking.sent_qty > 0) parts.push(`sent ${booking.sent_qty}`);
  if (booking.cancelled_qty > 0) parts.push(`cancelled ${booking.cancelled_qty}`);
  return parts.join(" · ");
}

const day = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

/** Today in India as YYYY-MM-DD, moved on by some days. */
export function istDate(addDays = 0): string {
  return new Date(Date.now() + addDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function supplyLabel(item: StockItem): string {
  if (item.supply_type === "limited") return item.available_qty > 0 ? `Limited edition · ${item.available_qty} free` : "Limited edition · sold out";
  const free = item.available_qty > 0 ? `${item.available_qty} free` : "none free";
  return `Replenishable · ${free} · about ${item.lead_time_days} days to restock`;
}

/** Order number and dispatch date, the note, and where the procurement requirement for the shortfall stands. */
export function bookingDetails(booking: Booking): string {
  const parts: string[] = [];
  if (booking.order_number) parts.push(`Order ${booking.order_number}`);
  if (booking.dispatch_date) parts.push(`dispatch ${day(booking.dispatch_date)}`);
  if (booking.requirement_status === "open") parts.push("requirement raised");
  if (booking.requirement_status === "vendor_assigned") parts.push("on order from vendor");
  if (booking.requirement_status === "partially_received") parts.push("partly received");
  if (booking.requirement_status === "received") parts.push("received at 3PGS");
  if (booking.expected_at && booking.requirement_status !== "received" && booking.requirement_status !== "cancelled") {
    parts.push(`expected ${day(booking.expected_at)}`);
  }
  if (booking.note) parts.push(booking.note);
  return parts.join(" · ");
}

/**
 * One key per intended action, kept until it succeeds, so a retry after a lost answer cannot book or send twice.
 */
export function actionKeys() {
  const keys = new Map<string, string>();
  return {
    for(action: string) {
      let key = keys.get(action);
      if (!key) keys.set(action, (key = crypto.randomUUID()));
      return key;
    },
    done(action: string) { keys.delete(action); },
  };
}
