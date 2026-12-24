import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => rpc(...args) },
}));

import { OperatorInboxOrderNoticePermission } from "../OperatorInboxOrderNoticePermission";

const payload = (status: string | null, authorized_until: string | null = "2099-01-01T00:00:00Z") => ({
  data: { case_id: "case-1", status, recorded_at: status && "2026-12-24T00:00:00Z", reason: null, authorized_until },
  error: null,
});
const show = (props: Partial<Parameters<typeof OperatorInboxOrderNoticePermission>[0]> = {}) =>
  render(<OperatorInboxOrderNoticePermission caseId="case-1" refreshKey={0} canOptIn canOptOut {...props} />);
const fill = () => {
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "PHONE_CALL" } });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: " Owner agreed on call " } });
};

beforeEach(() => rpc.mockReset());

describe("OperatorInboxOrderNoticePermission", () => {
  it("records permission only once the method and note are given", async () => {
    rpc.mockResolvedValueOnce(payload(null));
    show();
    expect(await screen.findByText(/No permission is recorded/)).toBeInTheDocument();
    const agree = screen.getByRole("button", { name: "Customer agreed" });
    expect(agree).toBeDisabled();
    fill();
    rpc.mockResolvedValueOnce(payload("OPTED_IN"));
    fireEvent.click(agree);
    expect(await screen.findByText(/This customer agreed to order updates/)).toBeInTheDocument();
    expect(rpc).toHaveBeenLastCalledWith("record_whatsapp_order_notice_permission_v1", {
      p_case_id: "case-1",
      p_status: "OPTED_IN",
      p_method: "PHONE_CALL",
      p_note: "Owner agreed on call",
    });
    expect(screen.queryByRole("button", { name: "Customer agreed" })).toBeNull();
  });

  it("keeps a saved answer when an older read arrives late", async () => {
    rpc.mockResolvedValueOnce(payload("OPTED_IN"));
    const view = show();
    await screen.findByRole("status");
    let answerLate: (value: unknown) => void = () => {};
    rpc.mockReturnValueOnce(new Promise((resolve) => { answerLate = resolve; }));
    view.rerender(<OperatorInboxOrderNoticePermission caseId="case-1" refreshKey={1} canOptIn canOptOut />);
    fill();
    rpc.mockResolvedValueOnce(payload("OPTED_OUT"));
    fireEvent.click(screen.getByRole("button", { name: "Customer said no" }));
    expect(await screen.findByText(/does not want order updates/)).toBeInTheDocument();
    await act(async () => { answerLate(payload("OPTED_IN")); await Promise.resolve(); });
    expect(screen.getByRole("status")).toHaveTextContent("does not want order updates");
  });

  it("explains a refusal and keeps what was typed", async () => {
    rpc.mockResolvedValueOnce(payload(null, null));
    show();
    await screen.findByRole("status");
    fill();
    rpc.mockResolvedValueOnce({ data: null, error: { message: "WA_NOTICE_SALES_ORDER_AUTHORITY_REQUIRED" } });
    fireEvent.click(screen.getByRole("button", { name: "Customer agreed" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was saved");
    expect(screen.getByRole("textbox")).toHaveValue(" Owner agreed on call ");
    expect(screen.getByRole("status")).toHaveTextContent("No permission is recorded");
  });

  it("offers only what the signed-in person may do", async () => {
    rpc.mockResolvedValueOnce(payload("OPTED_IN", null));
    show({ canOptIn: false, canOptOut: false });
    expect(await screen.findByRole("status")).toHaveTextContent("sales order authority has ended");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows nothing when Core cannot answer or the case changes", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    rpc.mockResolvedValueOnce({ data: null, error: { message: "function not found" } });
    const view = show();
    await waitFor(() => expect(console.warn).toHaveBeenCalled());
    expect(view.container).toBeEmptyDOMElement();
    rpc.mockResolvedValueOnce(payload("OPTED_IN"));
    view.rerender(<OperatorInboxOrderNoticePermission caseId="case-1" refreshKey={1} canOptIn canOptOut />);
    await screen.findByRole("status");
    rpc.mockReturnValueOnce(new Promise(() => {}));
    view.rerender(<OperatorInboxOrderNoticePermission caseId="case-2" refreshKey={1} canOptIn canOptOut />);
    expect(view.container).toBeEmptyDOMElement();
  });
});
