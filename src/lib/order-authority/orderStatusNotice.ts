import { supabase } from "@/integrations/supabase/client";
import type { AuthorityRpcResult } from "./orderAuthorityClient";

export type OrderStatusNotice = "order_confirmed" | "order_dispatched" | "order_delivered";

/**
 * Asks Core to consider the customer's WhatsApp notice for a completed order
 * step. Core alone decides whether it is switched on, whether the event is
 * proven, who may receive it and what it says, and sends each notice once.
 * It never throws, so a notice can't fail the order step that just succeeded.
 */
export async function requestOrderStatusNotice(
  orderId: string,
  notice: OrderStatusNotice,
  result: Pick<AuthorityRpcResult, "already_applied">,
): Promise<void> {
  // A replayed step is not a new event.
  if (result.already_applied) return;
  try {
    const { data, error } = await supabase.functions.invoke("notify-event", {
      body: { event: "order_status_notice", orderId, notice },
      timeout: 20_000,
    });
    if (error) console.warn("[orderStatusNotice] not requested:", error.message);
    else if (data?.success !== true) console.info("[orderStatusNotice] not sent:", data?.reason);
  } catch (error) {
    console.warn("[orderStatusNotice] not requested:", error);
  }
}
