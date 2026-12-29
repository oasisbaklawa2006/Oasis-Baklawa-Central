export interface OutputRow {
  produced_qty: number;
  wasted_qty: number;
  execution_metadata: { waste_reason?: string } | null;
  job: { product_id: string; product: { name: string | null } | null } | null;
}
export interface Line { id: string; name: string; made: number; wasted: number; reasons: string[] }

const round = (value: number) => Math.round(value * 1000) / 1000;

/** One line per product: quantities of different products may be in different units, so they are never added. */
export function summarise(rows: OutputRow[]): Line[] {
  const lines = new Map<string, Line>();
  for (const row of rows) {
    const id = row.job?.product_id ?? "unknown";
    const line = lines.get(id) ?? { id, name: row.job?.product?.name ?? "Unknown product", made: 0, wasted: 0, reasons: [] };
    line.made = round(line.made + Number(row.produced_qty));
    line.wasted = round(line.wasted + Number(row.wasted_qty));
    const reason = row.execution_metadata?.waste_reason;
    if (reason && !line.reasons.includes(reason)) line.reasons.push(reason);
    lines.set(id, line);
  }
  return [...lines.values()].sort((a, b) => a.name.localeCompare(b.name));
}

