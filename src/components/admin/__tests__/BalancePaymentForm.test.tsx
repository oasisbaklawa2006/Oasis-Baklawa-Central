import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ proof: vi.fn(), verify: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/order-authority/paymentAuthorityClient", async (original) => ({
  ...(await original<object>()), recordPaymentProof: h.proof, verifyPayment: h.verify,
}));
vi.mock("@/components/admin/OrderDocumentField", () => ({
  OrderDocumentField: ({ onChange }: { onChange: (value: string) => void }) => <button onClick={() => { onChange("storage:receipts/r1"); }}>Attach</button>,
}));

import { BalancePaymentForm } from "../BalancePaymentForm";

const onRecorded = vi.fn(() => Promise.resolve());
const open = () => render(<BalancePaymentForm orderId="o1" piId="p1" commercialVersionId="v1" balanceDue={1300} actorId="a1" onRecorded={onRecorded} />);
const save = () => { fireEvent.click(screen.getByRole("button", { name: "Save payment" })); };

beforeEach(() => {
  vi.clearAllMocks();
  h.proof.mockResolvedValue({ paymentId: "pay1" });
  h.verify.mockResolvedValue({});
});

describe("BalancePaymentForm", () => {
  it("needs a reference and a receipt before anything is sent", () => {
    open();
    save();
    expect(h.toast.error).toHaveBeenLastCalledWith("Enter the bank or cheque reference.");
    fireEvent.change(screen.getByLabelText("UTR or cheque number"), { target: { value: "UTR1" } });
    save();
    expect(h.toast.error).toHaveBeenLastCalledWith("Attach the receipt first.");
    expect(h.proof).not.toHaveBeenCalled();
  });

  it("records then verifies the balance, and a retry carries the same keys", async () => {
    h.verify.mockRejectedValueOnce(new Error("Failed to fetch"));
    open();
    fireEvent.change(screen.getByLabelText("UTR or cheque number"), { target: { value: "UTR1" } });
    fireEvent.click(screen.getByText("Attach"));
    save();
    await waitFor(() => { expect(h.toast.error).toHaveBeenCalledWith("No connection. Check the internet and try again."); });
    await waitFor(() => { expect(screen.getByRole("button", { name: "Save payment" })).toBeEnabled(); });
    save();
    await waitFor(() => { expect(h.toast.success).toHaveBeenCalledWith("₹1,300 received and verified."); });
    expect(h.proof.mock.calls[0]).toEqual(h.proof.mock.calls[1]);
    expect(h.verify.mock.calls[0]).toEqual(h.verify.mock.calls[1]);
    expect(h.proof).toHaveBeenCalledWith(expect.objectContaining({ paymentType: "balance", submittedAmount: 1300, externalReference: "UTR1", proofEvidenceReference: "storage:receipts/r1" }));
    expect(h.verify).toHaveBeenCalledWith(expect.objectContaining({ paymentId: "pay1", verifiedAmount: 1300 }));
  });
});
