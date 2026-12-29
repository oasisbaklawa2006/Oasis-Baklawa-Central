import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import QuickEntryTab from "../QuickEntryTab";

const quickLogToRgs = vi.fn();
const toastError = vi.fn();
vi.mock("@/lib/production-lifecycle", () => ({ productionGovernedRpc: { quickLogToRgs: (...a: unknown[]) => quickLogToRgs(...a) } }));
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => Promise.resolve({ data: [{ id: "p1", name: "Kataif", image_url: null, sku: "K", production_department: "arabic_sweets" }] }),
      }),
    }),
  },
}));

describe("QuickEntryTab", () => {
  it("does not silently drop wastage when nothing was made", async () => {
    render(<QuickEntryTab department="ARABIC_SWEETS" departmentLabel="Arabic Sweets" userId="u1" />);
    await screen.findByText("Kataif");
    fireEvent.click(screen.getByText("+", { selector: "button.text-red-500" }));
    fireEvent.click(screen.getByRole("button", { name: "Push to Store Inventory" }));
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining("Kataif"));
    expect(quickLogToRgs).not.toHaveBeenCalled();
    expect(screen.getByText("🗑 1")).toBeTruthy();
  });
});
