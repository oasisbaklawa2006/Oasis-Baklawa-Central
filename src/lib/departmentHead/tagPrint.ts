import { supabase } from "@/integrations/supabase/client";

/** The database side of tray tags: the dates on the tag and the print log. */
interface Failure { code?: string; message?: string }
interface Result { data: unknown; error: Failure | null }
const db = supabase as unknown as {
  from: (relation: string) => { select: (columns: string) => { eq: (column: string, value: string) => { maybeSingle: () => PromiseLike<Result> } } };
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<Result>;
};

export interface TagBatch { id: string; madeOn: string; useBy: string | null }

export function shelfLifeEnd(madeOn: string, shelfLifeDays: number | null | undefined): string | null {
  if (!shelfLifeDays || shelfLifeDays <= 0) return null;
  const date = new Date(`${madeOn}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + shelfLifeDays);
  return date.toISOString().slice(0, 10);
}

export async function findTagBatch(batchCode: string): Promise<TagBatch | null> {
  const { data, error } = await db.from("production_batches_v1")
    .select("id, mfg_date, job:production_jobs(product:products(shelf_life_days))")
    .eq("batch_code", batchCode).maybeSingle();
  if (error) throw new Error(error.message || "Could not read the batch");
  const row = data as { id: string; mfg_date: string; job: { product: { shelf_life_days: number | null } | null } | null } | null;
  return row ? { id: row.id, madeOn: row.mfg_date, useBy: shelfLifeEnd(row.mfg_date, row.job?.product?.shelf_life_days) } : null;
}

export type PrintLog = "logged" | "reason-needed" | "no-log";

export async function logTagPrint(batchId: string, trays: number, reason: string, requestId: string): Promise<PrintLog> {
  const { error } = await db.rpc("record_production_tag_print_v1", {
    p_batch_id: batchId, p_trays: trays, p_reason: reason.trim() || null, p_client_request_id: requestId,
  });
  if (!error) return "logged";
  if (error.message?.includes("REPRINT_REASON_REQUIRED")) return "reason-needed";
  // The database has not had this release yet: printing carries on as it did before.
  if (error.code === "PGRST202") return "no-log";
  throw new Error(error.message || "Could not log the print");
}
