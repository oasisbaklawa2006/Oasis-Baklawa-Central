import { supabase } from "@/integrations/supabase/client";

/**
 * Core's governed batch code (`mint_production_batch_v1`): one per job and shift.
 * Returns null when no shift is open or Core refuses, so recording output is never blocked by it.
 */
interface Query extends PromiseLike<{ data: unknown; error: unknown }> {
  select: (columns: string) => Query;
  eq: (column: string, value: string) => Query;
  is: (column: string, value: null) => Query;
  order: (column: string, options: { ascending: boolean }) => Query;
}
const db = supabase as unknown as {
  from: (relation: string) => Query;
  rpc: (name: string, args: Record<string, string>) => PromiseLike<{ data: unknown; error: unknown }>;
};

interface ShiftWindow { shift_code: string; starts_at: string; ends_at: string; grace_minutes: number | null }

const istDate = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(at);
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const istMinutes = (at: Date) =>
  minutesOf(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(at));

/** Shifts open at this IST time (grace included), the latest-starting first. */
export function openShifts(windows: ShiftWindow[], at: Date): string[] {
  const now = istMinutes(at);
  const day = 24 * 60;
  return windows
    .map((w) => {
      const start = minutesOf(w.starts_at);
      const length = (minutesOf(w.ends_at) - start + day) % day + (w.grace_minutes ?? 0);
      return { code: w.shift_code, since: (now - start + day) % day, length };
    })
    .filter((w) => w.since <= w.length)
    .sort((a, b) => a.since - b.since)
    .map((w) => w.code);
}

export async function jobBatchCode(jobId: string, userId: string, at: Date = new Date()): Promise<string | null> {
  try {
    const windows = await db.from("production_shift_windows_v1").select("shift_code, starts_at, ends_at, grace_minutes");
    const dates = [istDate(at), istDate(new Date(at.getTime() - 24 * 60 * 60 * 1000))];
    for (const shift of openShifts((windows.data ?? []) as ShiftWindow[], at)) {
      const found = await db.from("production_batches_v1").select("batch_code, mfg_date")
        .eq("job_id", jobId).eq("shift_code", shift).is("parent_batch_id", null).order("mfg_date", { ascending: false });
      const latest = ((found.data ?? []) as { batch_code: string; mfg_date: string }[]).at(0);
      // A night shift that runs past midnight keeps the date it began on.
      if (latest && (latest.mfg_date === dates[0] || (shift === "C" && latest.mfg_date === dates[1]))) return latest.batch_code;
      const minted = await db.rpc("mint_production_batch_v1", {
        p_job_id: jobId,
        p_shift_code: shift,
        p_client_request_id: `${jobId}:${dates[0]}:${shift}:${userId}`,
      });
      const code = (minted.data as { batch_code?: string } | null)?.batch_code;
      if (!minted.error && code) return code;
    }
    return null;
  } catch (error) {
    console.warn("Batch code unavailable; the job keeps its batch", error);
    return null;
  }
}
