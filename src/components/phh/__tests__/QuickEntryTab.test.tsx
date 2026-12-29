import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import QuickEntryTab from "../QuickEntryTab";

const quickLogToRgs = vi.fn();
const logWastage = vi.fn();
const toastError = vi.fn();
vi.mock("@/lib/production-lifecycle", () => ({ productionGovernedRpc: { quickLogToRgs: (...a: unknown[]) => quickLogToRgs(...a), logWastage: (...a: unknown[]) => logWastage(...a) } }));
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

async function wasteOneOnly() {
  render(<QuickEntryTab department="ARABIC_SWEETS" departmentLabel="Arabic Sweets" userId="u1" />);
  await screen.findByText("Kataif");
  fireEvent.click(screen.getByText("+", { selector: "button.text-red-500" }));
}

const chooseReason = () => {
  fireEvent.change(screen.getByLabelText("Why was Kataif wasted?"), { target: { value: "Trimming" } });
};
const record = () => { fireEvent.click(screen.getByRole("button", { name: "Record wastage" })); };

describe("QuickEntryTab wastage with nothing made", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("asks for a reason before saving", async () => {
    await wasteOneOnly();
    record();
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining("Kataif"));
    expect(logWastage).not.toHaveBeenCalled();
  });

  it("records it without sending anything to Ready Goods", async () => {
    logWastage.mockResolvedValue({ data: null, error: null });
    await wasteOneOnly();
    chooseReason();
    record();
    await waitFor(() => { expect(screen.getByText("🗑 0")).toBeTruthy(); });
    expect(logWastage).toHaveBeenCalledWith(expect.objectContaining({ p_product_id: "p1", p_wasted_qty: 1, p_reason: "Trimming" }));
    expect(quickLogToRgs).not.toHaveBeenCalled();
  });

  it("keeps a failed line and retries it under the same id", async () => {
    logWastage.mockResolvedValue({ data: null, error: { message: "offline" } });
    await wasteOneOnly();
    chooseReason();
    record();
    await waitFor(() => { expect(toastError).toHaveBeenCalledTimes(1); });
    expect(screen.getByText("🗑 1")).toBeTruthy();
    record();
    await waitFor(() => { expect(logWastage).toHaveBeenCalledTimes(2); });
    const ids = logWastage.mock.calls.map((c) => (c[0] as { p_correlation_id: string }).p_correlation_id);
    expect(ids[0]).toBe(ids[1]);
  });
});
