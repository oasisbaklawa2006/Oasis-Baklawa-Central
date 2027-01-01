import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchOrderDispatchAttentionItems,
  type OrderDispatchAttentionItemsResult,
} from "@/lib/appverse/fetchOrderDispatchAttentionItems";
import { fetchOrdersAwaitingConfirmation } from "@/lib/appverse/fetchOrdersAwaitingConfirmation";
import { canConfirmOrders } from "@/lib/appverse/orderConfirmation";

/**
 * Feeds the H01 attention strip. Wires order dispatch priority/SLA and, for
 * roles that can confirm, orders waiting to be confirmed. Finance
 * hold, production blocker, stock/reservation risk, packing/gate exception,
 * and WhatsApp/support SLA are separate domains, each needing their own
 * verified query, and are not aggregated here yet.
 */
export function useAttentionItems(role: string | null = null) {
  const confirms = canConfirmOrders(role);
  const [result, setResult] = useState<OrderDispatchAttentionItemsResult>({ items: [], error: null });
  const [loading, setLoading] = useState(true);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      fetchOrderDispatchAttentionItems(supabase),
      confirms ? fetchOrdersAwaitingConfirmation(supabase) : { items: [], error: null },
    ]).then(([dispatch, awaiting]) => {
      if (!cancelled) {
        setResult({
          items: [...awaiting.items, ...dispatch.items],
          error: [awaiting.error, dispatch.error].filter(Boolean).join(" ") || null,
        });
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [refreshToken, confirms]);

  return {
    ...result,
    loading,
    refresh: () => {
      setRefreshToken((t) => t + 1);
    },
  };
}
