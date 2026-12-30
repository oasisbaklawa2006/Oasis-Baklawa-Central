import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { loadApprovedAliasCatalog } from "@/lib/product-intelligence/loadApprovedAliasCatalog";
import type { ApprovedAliasCatalog } from "@/lib/product-intelligence/types";
import { matchOrderLine, type OrderLineMatch } from "@/lib/wa-governance/orderLineMatch";
import type { ProductResolutionAiInterpretation } from "@/lib/wa-governance/productResolutionTypes";

type OrderLines = NonNullable<ProductResolutionAiInterpretation["conclusion"]>["order_lines"];
type CatalogState = ApprovedAliasCatalog | "loading" | "failed";

function MatchText({ match }: { match: OrderLineMatch }) {
  if (match.kind === "matched") {
    return <p className="text-emerald-800">Your product: {match.name}{match.sku ? ` (${match.sku})` : ""}</p>;
  }
  if (match.kind === "choose") return <p className="text-amber-800">Check which one: {match.names.join(", ")}</p>;
  if (match.kind === "none") return <p className="text-amber-800">Not found in your product list</p>;
  return <p className="text-gray-500">Could not check your product list</p>;
}

/** The items the AI read, each checked against the live product list. */
export function AiOrderLines({ lines }: { lines: OrderLines }) {
  const [catalog, setCatalog] = useState<CatalogState>("loading");

  useEffect(() => {
    let current = true;
    loadApprovedAliasCatalog(supabase).then(
      (loaded) => { if (current) setCatalog(loaded); },
      () => { if (current) setCatalog("failed"); },
    );
    return () => { current = false; };
  }, []);

  return (
    <div className="mt-3">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Items asked for</p>
      <ul className="space-y-1 text-xs">
        {lines.map((line, index) => (
          <li key={`${line.product_name}:${line.sku}:${index}`} className="rounded border border-emerald-100 bg-white/80 px-2 py-1.5">
            <span className="font-medium">{line.product_name || line.sku || "Product not clear"}</span>
            {line.quantity != null ? ` · ${line.quantity}${line.unit ? ` ${line.unit}` : ""}` : " · quantity not clear"}
            {line.sku ? ` · ${line.sku}` : ""}
            {line.status === "explicit" ? null : <span className="ml-1 text-gray-500">({line.status})</span>}
            {catalog === "loading"
              ? <p className="text-gray-500">Checking your product list…</p>
              : <MatchText match={catalog === "failed" ? { kind: "unchecked" } : matchOrderLine(catalog, line.product_name)} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
