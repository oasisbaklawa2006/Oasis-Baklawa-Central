import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchOrderDispatchAttentionItems,
  type OrderDispatchAttentionItemsResult,
} from "@/lib/appverse/fetchOrderDispatchAttentionItems";

/**
 * Feeds the H01 attention strip. Currently wires one real domain -- order
 * dispatch priority/SLA (see fetchOrderDispatchAttentionItems.ts). Finance
 * hold, production blocker, stock/reservation risk, packing/gate exception,
 * and WhatsApp/support SLA are separate domains, each needing their own
 * verified query, and are not aggregated here yet.
 */
export function useAttentionItems() {
  const [result, setResult] = useState<OrderDispatchAttentionItemsResult>({ items: [], error: null });
  const [loading, setLoading] = useState(true);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchOrderDispatchAttentionItems(supabase).then((res) => {
      if (!cancelled) {
        setResult(res);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [refreshToken]);

  return {
    ...result,
    loading,
    refresh: () => {
      setRefreshToken((t) => t + 1);
    },
  };
}
