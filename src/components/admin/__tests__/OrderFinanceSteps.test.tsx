import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ create: vi.fn(), issue: vi.fn(), advance: vi.fn(), release: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/lib/order-authority/proformaAuthorityClient", () => ({ createProforma: h.create, issueProforma: h.issue }));
vi.mock("@/lib/order-authority/orderAuthorityClient", () => ({ markAdvanceVerified: h.advance, releaseOrderToInProduction: h.release }));

import type { OrderFinanceStage } from "@/lib/order-authority/proformaAuthorityClient";
import { OrderFinanceSteps } from "../OrderFinanceSteps";

const proforma = { id: "p1", commercialVersionId: "v1", status: "ISSUED" as const, number: "PI-1" };
const onRecordAdvance = vi.fn();
const onChanged = vi.fn();
const open = (stage: OrderFinanceStage | undefined) =>
  render(<OrderFinanceSteps orderId="o1" actorId="a1" stage={stage} onRecordAdvance={onRecordAdvance} onChanged={onChanged} />);

beforeEach(() => {
  vi.clearAllMocks();
  h.create.mockResolvedValue("p1");
  h.issue.mockResolvedValue("PI-1");
  h.advance.mockResolvedValue({});
  h.release.mockResolvedValue({});
});

describe("OrderFinanceSteps", () => {
  it("creates and issues the proforma in one press", async () => {
    open({ step: "create_proforma", commercialVersionId: "v1" });
    fireEvent.click(screen.getByRole("button", { name: "Create proforma invoice" }));
    await waitFor(() => { expect(h.toast.success).toHaveBeenCalledWith("Proforma PI-1 issued. The customer can now pay the advance."); });
    expect(h.create).toHaveBeenCalledWith("o1", "v1", "a1");
    expect(h.issue).toHaveBeenCalledWith("p1", "a1");
  });

  it("shows what the advance still needs and opens the payment form", () => {
    open({ step: "record_advance", proforma, required: 6500, covered: 500 });
    expect(screen.getByText(/Advance needed ₹6,500. Received ₹500./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Record advance payment" }));
    expect(onRecordAdvance).toHaveBeenCalledOnce();
  });

  it("does not release when the advance step is refused, and says why", async () => {
    h.advance.mockRejectedValue(new Error("ORDER_PAYMENT_AAL2_REQUIRED"));
    open({ step: "release", proforma, required: 6500, covered: 6500 });
    fireEvent.click(screen.getByRole("button", { name: "Release to production" }));
    await waitFor(() => { expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("authenticator code")); });
    expect(h.release).not.toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it("offers no button for an older order without prices", () => {
    open({ step: "no_price_record" });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
