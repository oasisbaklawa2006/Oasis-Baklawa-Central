import { supabase } from "@/integrations/supabase/client";

/** Core's two kinds of bill of materials: parts of one ready pack, and parts of one assembled hamper. */
export type BomKind = "internal_bom" | "hamper_bom";

export type BomLine = {
  id: string;
  product_id: string;
  component_product_id: string | null;
  component_name: string | null;
  quantity_per_unit: number;
  source_department: string | null;
  source_store_code: string | null;
};
export type ProductName = { name: string; sku: string | null };
export type BomPart = { key: string; name: string; sku: string | null; quantity: number; store: string };
export type Bom = { productId: string; name: string; sku: string | null; parts: BomPart[] };

const PAGE = 1000;
const CHUNK = 200;

/** The same reading of a line's store as the Packing floor uses when it asks the stores for material. */
function storeOf(line: BomLine): string {
  if (line.source_store_code === "3PGS" || line.source_department === "third_party_goods_store") return "3PGS";
  if (line.source_store_code === "FINISHED_GOODS" || line.source_department === "ready_goods_store") return "RGS";
  return line.source_store_code ?? "Not set";
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export function groupBoms(lines: BomLine[], products: Map<string, ProductName>): Bom[] {
  const boms = new Map<string, Bom>();
  for (const line of lines) {
    const product = products.get(line.product_id);
    const bom = boms.get(line.product_id)
      ?? { productId: line.product_id, name: product?.name ?? "Unknown product", sku: product?.sku ?? null, parts: [] };
    boms.set(line.product_id, bom);
    const component = line.component_product_id ? products.get(line.component_product_id) : undefined;
    const name = component?.name ?? line.component_name ?? "Unnamed part";
    bom.parts.push({ key: line.component_product_id ?? `name:${name.toLowerCase()}`, name, sku: component?.sku ?? null, quantity: line.quantity_per_unit, store: storeOf(line) });
  }
  for (const bom of boms.values()) bom.parts.sort(byName);
  return [...boms.values()].sort(byName);
}

/** Total of each part, per store, for the number of units entered against each product. */
export function rollUp(boms: Bom[], wanted: Partial<Record<string, string>>): BomPart[] {
  const totals = new Map<string, BomPart>();
  for (const bom of boms) {
    const units = Number(wanted[bom.productId] ?? 0);
    if (!Number.isFinite(units) || units <= 0) continue;
    for (const part of bom.parts) {
      const key = `${part.key}|${part.store}`;
      const total = totals.get(key) ?? { ...part, key, quantity: 0 };
      total.quantity += part.quantity * units;
      totals.set(key, total);
    }
  }
  return [...totals.values()].sort(byName);
}

function readLines(kind: BomKind, now: string, from: number) {
  return supabase
    .from("product_bom")
    .select("id, product_id, component_product_id, component_name, quantity_per_unit, source_department, source_store_code")
    .eq("bom_type", kind)
    .lte("effective_from", now)
    .or(`effective_until.is.null,effective_until.gt.${now}`)
    .order("product_id")
    .order("id")
    .range(from, from + PAGE - 1);
}

async function allLines(kind: BomKind, now: string, from = 0, earlier: BomLine[] = []): Promise<BomLine[]> {
  const { data, error } = await readLines(kind, now, from);
  if (error) throw new Error("The bills of materials could not be read. Try again.");
  const lines = [...earlier, ...data];
  return data.length < PAGE ? lines : allLines(kind, now, from + PAGE, lines);
}

export async function loadBoms(kind: BomKind): Promise<Bom[]> {
  const lines = await allLines(kind, new Date().toISOString());
  const ids = [...new Set(lines.flatMap((line) => [line.product_id, line.component_product_id ?? line.product_id]))];
  const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, at) => ids.slice(at * CHUNK, (at + 1) * CHUNK));
  const reads = await Promise.all(chunks.map((chunk) => supabase.from("products").select("id, name, sku").in("id", chunk)));
  const products = new Map<string, ProductName>();
  for (const { data, error } of reads) {
    if (error) throw new Error("The product names could not be read. Try again.");
    for (const row of data) products.set(row.id, { name: row.name, sku: row.sku });
  }
  return groupBoms(lines, products);
}
