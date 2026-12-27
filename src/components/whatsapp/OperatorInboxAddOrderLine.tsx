import { useEffect, useId, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { postgrestIlikeContainsPattern } from "@/lib/wa-governance/clientResolutionIlike";
import { OPERATOR_LINE_UNITS, validOperatorQuantity, type OperatorOrderLine } from "@/lib/wa-governance/operatorOrderLines";

type ProductHit = { id: string; name: string; sku: string | null };

/** Adds a product the AI missed, before the order draft is saved. */
export function OperatorInboxAddOrderLine({ onAdd }: { onAdd: (line: OperatorOrderLine) => void }) {
  const id = useId();
  const [search, setSearch] = useState("");
  const [hits, setHits] = useState<ProductHit[]>([]);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [product, setProduct] = useState<ProductHit | null>(null);
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState<string>("kg");
  const term = search.trim();

  useEffect(() => {
    setHits([]);
    setSearched(false);
    setError(null);
    if (term.length < 2 || product) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void supabase
        .from("products")
        .select("id,name,sku")
        .eq("is_active", true)
        .ilike("name", postgrestIlikeContainsPattern(term))
        .order("name")
        .limit(8)
        .then(({ data, error: failure }) => {
          if (cancelled) return;
          if (failure) setError("Could not search products. Try again.");
          else setHits((data ?? []) as ProductHit[]);
          setSearched(true);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [term, product]);

  const amount = validOperatorQuantity(quantity);
  const add = () => {
    if (!product || amount === null) return;
    onAdd({ productId: product.id, productName: product.name, sku: product.sku, quantity: amount, unit });
    setSearch("");
    setProduct(null);
    setQuantity("");
  };

  return (
    <div className="mt-3 rounded border border-teal-200 bg-white p-2 text-xs" data-operator-inbox-add-line>
      <label htmlFor={`${id}-product`} className="font-medium text-teal-950">
        Add a product the AI missed
      </label>
      <Input
        id={`${id}-product`}
        className="mt-1 h-9 text-sm"
        value={product ? product.name : search}
        placeholder="Type a product name"
        autoComplete="off"
        onChange={(event) => {
          setProduct(null);
          setSearch(event.target.value);
        }}
      />
      {hits.length > 0 ? (
        <ul className="mt-1 max-h-44 overflow-y-auto rounded border border-teal-100">
          {hits.map((hit) => (
            <li key={hit.id}>
              <button
                type="button"
                className="min-h-10 w-full px-2 py-1.5 text-left hover:bg-teal-50 focus-visible:bg-teal-50 focus-visible:outline-none"
                onClick={() => { setProduct(hit); }}
              >
                {hit.name}
                {hit.sku ? <span className="block text-[11px] text-teal-800/70">{hit.sku}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : searched && !error ? (
        <p className="mt-1 text-teal-900/80">No active product has this name.</p>
      ) : null}
      {error ? <p className="mt-1 text-red-800" role="alert">{error}</p> : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          type="number"
          min={0}
          step="any"
          inputMode="decimal"
          className="h-9 w-24 text-sm"
          value={quantity}
          placeholder="Quantity"
          aria-label="Quantity"
          onChange={(event) => { setQuantity(event.target.value); }}
        />
        <select
          className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
          value={unit}
          aria-label="Unit"
          onChange={(event) => { setUnit(event.target.value); }}
        >
          {OPERATOR_LINE_UNITS.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
        <Button type="button" size="sm" className="h-9" disabled={!product || amount === null} onClick={add}>
          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> Add
        </Button>
      </div>
    </div>
  );
}
