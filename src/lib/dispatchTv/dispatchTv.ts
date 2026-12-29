import { supabase } from "@/integrations/supabase/client";

/** Core `dispatch_tv_board_v1`: orders waiting to leave. It carries no price, value or payment field. */
export interface DispatchWallOrder {
  order_id: string;
  order_number: string | null;
  customer: string | null;
  /** yyyy-mm-dd, or null when the order has no dispatch date. */
  due_date: string | null;
  cleared: boolean;
  cartons: number;
  items: number;
  courier: string | null;
  tracking: string | null;
  instructions: string | null;
}

export interface DispatchWallBoard {
  server_now: string;
  today: string;
  total: number;
  late: number;
  due_today: number;
  cleared: number;
  orders: DispatchWallOrder[];
}

interface Result { data: unknown; error: { message?: string } | null }
type Rpc = (name: string) => PromiseLike<Result>;

export async function loadDispatchBoard(): Promise<DispatchWallBoard> {
  const { data, error } = await (supabase.rpc as unknown as Rpc).call(supabase, "dispatch_tv_board_v1");
  if (error) throw new Error(error.message ?? "The dispatch board could not be read");
  const board = data as Partial<DispatchWallBoard> | null;
  if (!board || !Array.isArray(board.orders)) throw new Error("The dispatch board could not be read");
  return board as DispatchWallBoard;
}

export const orderLabel = (order: DispatchWallOrder) => order.order_number ?? `Order ${order.order_id.slice(0, 8)}`;

export function dueText(order: DispatchWallOrder, today: string): string {
  if (!order.due_date) return "No date";
  if (order.due_date < today) return "Late";
  if (order.due_date === today) return "Today";
  return new Date(`${order.due_date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}
