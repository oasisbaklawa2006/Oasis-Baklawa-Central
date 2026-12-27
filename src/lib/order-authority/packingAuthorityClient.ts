import { supabase } from "@/integrations/supabase/client";
import { coreErrorText } from "@/lib/coreErrorText";

type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export interface LinePackingResult {
  packedQty: number;
  complete: boolean;
}

/**
 * Records that one order line is packed. Core works out the quantity from what Ready Goods accepted for the line, so
 * nobody types it. More stock accepted later can raise it by pressing again.
 */
export async function completeOrderLinePacking(orderItemId: string): Promise<LinePackingResult> {
  const { data, error } = await (supabase as unknown as RpcClient).rpc("complete_order_item_from_production_v1", {
    p_order_item_id: orderItemId,
    p_correlation_id: crypto.randomUUID(),
  });
  if (error) throw new Error(coreErrorText(error, "Could not confirm this item as packed."));
  const result = (data ?? {}) as { ok?: boolean; packed_qty?: number; outcome?: string };
  if (!result.ok) throw new Error("Could not confirm this item as packed.");
  return { packedQty: Number(result.packed_qty ?? 0), complete: result.outcome === "COMPLETE" };
}
