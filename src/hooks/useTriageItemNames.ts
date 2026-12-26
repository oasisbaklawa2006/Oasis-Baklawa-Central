import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { CoreTriageItem } from "@/lib/core-contracts/opsTriageItemsContract";

const idsOf = (items: readonly CoreTriageItem[], kind: string) =>
  items
    .filter((item) => item.sourceKey.startsWith(`${kind}:`))
    .map((item) => item.sourceKey.slice(kind.length + 1))
    .sort()
    .join(",");

/**
 * The words staff know a triage item by: the order number, or the customer of a WhatsApp message.
 * Keyed by source key. A name that cannot be read is left out, and the queue shows the short id instead.
 */
export function useTriageItemNames(items: readonly CoreTriageItem[]): ReadonlyMap<string, string> {
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const orderIds = useMemo(() => idsOf(items, "order"), [items]);
  const caseIds = useMemo(() => idsOf(items, "wa_case"), [items]);

  useEffect(() => {
    let live = true;
    const read = async () => {
      const [orders, cases] = await Promise.all([
        orderIds
          ? supabase.from("orders").select("id, order_number, companies(business_name)").in("id", orderIds.split(","))
          : null,
        caseIds
          ? supabase.from("whatsapp_communication_cases").select("id, companies(business_name)").in("id", caseIds.split(","))
          : null,
      ]);
      if (!live) return;
      const next = new Map<string, string>();
      for (const row of orders?.data ?? []) {
        const name = [row.order_number, row.companies?.business_name].filter(Boolean).join(" · ");
        if (name) next.set(`order:${row.id}`, name);
      }
      for (const row of cases?.data ?? []) {
        next.set(`wa_case:${row.id}`, row.companies?.business_name ?? "customer not verified");
      }
      setNames(next);
    };
    void read();
    return () => {
      live = false;
    };
  }, [orderIds, caseIds]);

  return names;
}
