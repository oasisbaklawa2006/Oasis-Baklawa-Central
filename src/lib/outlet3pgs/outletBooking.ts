import { supabase } from "@/integrations/supabase/client";

/** Outlet booking of 3PGS stock. Core owns every rule; these are its only doors for the outlet and the 3PGS store. */
interface RpcResult { data: unknown; error: { message?: string } | null }
const db = supabase as unknown as { rpc: (name: string, args?: Record<string, unknown>) => PromiseLike<RpcResult> };

async function call<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message || "Something went wrong. Please try again.");
  return data as T;
}

export interface OutletContext { outlet_code: string | null; outlet_name: string | null; is_store_operator: boolean; can_assign_logins: boolean }
export interface StockItem { product_id: string; sku: string; product_name: string; available_qty: number }
export interface Delivery { issue_id: string; qty: number }
export interface Booking {
  reservation_id: string; outlet_code: string; outlet_name: string; product_id: string; sku: string; product_name: string | null;
  requested_qty: number; held_qty: number; sent_qty: number; cancelled_qty: number; waiting_qty: number;
  status: string; booked_at: string; unconfirmed: Delivery[];
}
export interface OutletLogins { outlets: { code: string; name: string }[]; logins: { user_id: string; email: string; outlet_code: string | null }[] }

export const outletApi = {
  context: () => call<OutletContext>("outlet_3pgs_context_v1"),
  items: () => call<StockItem[]>("outlet_3pgs_items_v1"),
  bookings: () => call<Booking[]>("list_outlet_3pgs_bookings_v1"),
  book: (item: StockItem, qty: number, key: string) =>
    call("book_outlet_3pgs_v1", { p_product_id: item.product_id, p_sku: item.sku, p_qty: qty, p_correlation_id: key }),
  cancel: (id: string, key: string) => call("cancel_outlet_3pgs_booking_v1", { p_reservation_id: id, p_correlation_id: key }),
  hold: (id: string, key: string) => call("hold_outlet_3pgs_booking_v1", { p_reservation_id: id, p_correlation_id: key }),
  send: (id: string, qty: number, key: string) => call("send_outlet_3pgs_booking_v1", { p_reservation_id: id, p_qty: qty, p_correlation_id: key }),
  confirm: (issueId: string, qty: number, key: string) =>
    call("confirm_outlet_3pgs_receipt_v1", { p_issue_id: issueId, p_received_qty: qty, p_correlation_id: key }),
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
