/** Transfers from Production still waiting on Ready Goods whose batch code is the one scanned. */
export function transfersForBatch<T extends { batch_number: string | null; status: string | null }>(transfers: T[], scanned: string): T[] {
  const code = scanned.trim().toUpperCase();
  if (!code) return [];
  return transfers.filter((t) => (t.status === "in_transit" || t.status === "received") && t.batch_number?.toUpperCase() === code);
}
