import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/** Shows the number staff know an order by, read from its id. */
export function OrderNumber({ orderId }: { orderId: string }) {
  const [orderNumber, setOrderNumber] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setOrderNumber(null);
    void supabase
      .from("orders")
      .select("order_number")
      .eq("id", orderId)
      .maybeSingle()
      .then(({ data }) => {
        if (live) setOrderNumber(data?.order_number ?? null);
      });
    return () => {
      live = false;
    };
  }, [orderId]);
  return <>{orderNumber ?? "(open)"}</>;
}
