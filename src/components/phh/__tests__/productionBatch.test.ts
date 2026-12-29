import { describe, expect, it, vi } from "vitest";
import { openShifts } from "../productionBatch";
import { summarise } from "../todaySummary";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const windows = [
  { shift_code: "A", starts_at: "09:00:00", ends_at: "13:00:00", grace_minutes: 30 },
  { shift_code: "B", starts_at: "14:00:00", ends_at: "19:00:00", grace_minutes: 30 },
  { shift_code: "C", starts_at: "20:00:00", ends_at: "01:00:00", grace_minutes: 30 },
];
const ist = (time: string) => new Date(`2026-12-29T${time}:00+05:30`);

describe("handheld batch and day totals", () => {
  it("picks the shift open at that IST time, including grace and past midnight", () => {
    expect(openShifts(windows, ist("09:00"))).toEqual(["A"]);
    expect(openShifts(windows, ist("13:20"))).toEqual(["A"]);
    expect(openShifts(windows, ist("13:45"))).toEqual([]);
    expect(openShifts(windows, ist("00:30"))).toEqual(["C"]);
  });

  it("totals each product on its own and keeps the reasons", () => {
    const row = (product: string, made: number, wasted: number, reason?: string) => ({
      produced_qty: made, wasted_qty: wasted, execution_metadata: reason ? { waste_reason: reason } : null,
      job: { product_id: product, product: { name: product } },
    });
    expect(summarise([row("Kataif", 2, 0.1, "Trimming"), row("Baklawa", 5, 0), row("Kataif", 3, 0.2, "Trimming")])).toEqual([
      { id: "Baklawa", name: "Baklawa", made: 5, wasted: 0, reasons: [] },
      { id: "Kataif", name: "Kataif", made: 5, wasted: 0.3, reasons: ["Trimming"] },
    ]);
  });
});
