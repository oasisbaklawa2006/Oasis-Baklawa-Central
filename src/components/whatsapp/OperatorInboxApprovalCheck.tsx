import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { SalesOrderDraftBundle } from "@/lib/wa-sales-order-draft/types";

type Minimum = { value: number; unit: string };

/** The last look before a message becomes an order: who it is for, what is in it, and the minimum for each product. */
export function OperatorInboxApprovalCheck({
  bundle,
  checked,
  disabled,
  onCheckedChange,
}: {
  bundle: SalesOrderDraftBundle;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const [minimums, setMinimums] = useState<Record<string, Minimum> | null>(null);
  const [failed, setFailed] = useState(false);
  const productKey = useMemo(
    () => [...new Set(bundle.lines.map((line) => line.product_id).filter(Boolean))].sort().join(","),
    [bundle.lines],
  );

  useEffect(() => {
    let live = true;
    setMinimums(null);
    setFailed(false);
    if (!productKey) return;
    void supabase
      .from("product_moq_rules")
      .select("product_id, moq_value, moq_uom")
      .eq("channel", "b2b")
      .eq("moq_applicable", true)
      .in("product_id", productKey.split(","))
      .then(({ data, error }) => {
        if (!live) return;
        setFailed(Boolean(error));
        const found: Record<string, Minimum> = {};
        for (const rule of data ?? []) {
          if (rule.moq_value) found[rule.product_id] = { value: Number(rule.moq_value), unit: rule.moq_uom ?? "" };
        }
        setMinimums(found);
      });
    return () => {
      live = false;
    };
  }, [productKey]);

  return (
    <div className="w-full rounded border border-indigo-200 bg-white p-2 text-xs text-indigo-950">
      <p className="font-semibold">Check before you approve</p>
      <p className="mt-1 whitespace-pre-wrap">They wrote: “{bundle.draft.original_whatsapp_text.trim() || "no text"}”</p>
      <p className="mt-1">Customer: {bundle.draft.company_name ?? "not matched"}</p>
      <p className="mt-1">This order has {bundle.lines.length === 1 ? "1 product" : `${bundle.lines.length} products`}:</p>
      <ul className="mt-1 space-y-1">
        {bundle.lines.map((line) => {
          const minimum = line.product_id ? minimums?.[line.product_id] : undefined;
          return (
            <li key={line.line_index}>
              {line.operator_quantity ?? line.normalized_quantity ?? line.raw_quantity ?? "No quantity"}{" "}
              {line.normalized_unit ?? line.raw_unit ?? ""} · {line.product_name ?? "No product"}
              <span className="block text-indigo-800/80">
                {failed
                  ? "Minimum order could not be loaded"
                  : !minimums
                    ? "Loading minimum order…"
                    : minimum
                      ? `Minimum order ${minimum.value} ${minimum.unit}`
                      : "No minimum order on file"}
              </span>
            </li>
          );
        })}
      </ul>
      <label className="mt-2 flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0"
          checked={checked}
          disabled={disabled}
          onChange={(event) => { onCheckedChange(event.target.checked); }}
        />
        <span>I checked the customer, products, quantities, packs and minimums.</span>
      </label>
    </div>
  );
}
