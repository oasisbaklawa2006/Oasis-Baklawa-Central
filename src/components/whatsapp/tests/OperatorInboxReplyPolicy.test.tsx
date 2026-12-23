import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const templates = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    from: () => ({ select: () => ({ eq: () => ({ order: () => templates() }) }) }),
  },
}));

import type { WhatsAppReplyPolicy } from "@/lib/wa-governance/replyPolicy";
import { OperatorInboxReplyPolicyNotice, OperatorInboxTemplateReply, useWhatsAppReplyPolicy } from "../OperatorInboxReplyPolicy";

const open: WhatsAppReplyPolicy = {
  contactId: "c1",
  optedOut: false,
  optedOutAt: null,
  windowExpiresAt: "2099-01-01T00:00:00Z",
  freeTextBlock: null,
};
const payload = (contact_id: string, free_text_block: string | null) => ({
  contact_id,
  opted_out: free_text_block === "WA_CONTACT_OPTED_OUT",
  opted_out_at: null,
  window_expires_at: null,
  free_text_block,
});

beforeEach(() => rpc.mockReset());

describe("useWhatsAppReplyPolicy", () => {
  it("blocks when Core says so and never carries a block over to another customer", async () => {
    rpc.mockResolvedValueOnce({ data: payload("c1", "WA_SERVICE_WINDOW_CLOSED"), error: null });
    const hook = renderHook(({ id }) => useWhatsAppReplyPolicy(id, 0), { initialProps: { id: "c1" } });
    await waitFor(() => expect(hook.result.current.block).toBe("WA_SERVICE_WINDOW_CLOSED"));
    rpc.mockReturnValueOnce(new Promise(() => {}));
    hook.rerender({ id: "c2" });
    expect(hook.result.current.block).toBeNull();
  });

  it("does not block when the policy cannot be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    rpc.mockResolvedValueOnce({ data: null, error: { message: "function not found" } });
    const hook = renderHook(() => useWhatsAppReplyPolicy("c1", 0));
    await act(async () => {});
    expect(hook.result.current.policy).toBeNull();
    expect(hook.result.current.block).toBeNull();
  });
});

describe("OperatorInboxReplyPolicyNotice", () => {
  it("records an opt-out with a reason", async () => {
    const onChanged = vi.fn();
    rpc.mockResolvedValueOnce({ data: payload("c1", "WA_CONTACT_OPTED_OUT"), error: null });
    render(<OperatorInboxReplyPolicyNotice policy={open} block={null} canOptOut canOptIn={false} onChanged={onChanged} />);
    expect(screen.getByRole("status")).toHaveTextContent("You can reply until");
    fireEvent.click(screen.getByRole("button", { name: "Record opt-out" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Asked by phone" } });
    fireEvent.click(screen.getByRole("button", { name: "Record opt-out" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ optedOut: true })));
  });

  it("explains an opt-out and hides the change from staff who may not reverse it", () => {
    render(
      <OperatorInboxReplyPolicyNotice
        policy={{ ...open, optedOut: true }}
        block="WA_CONTACT_OPTED_OUT"
        canOptOut
        canOptIn={false}
        onChanged={vi.fn()}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("asked us to stop messaging");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the form open and shows the error when saving fails", async () => {
    const onChanged = vi.fn();
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Not allowed" } });
    render(<OperatorInboxReplyPolicyNotice policy={open} block={null} canOptOut canOptIn onChanged={onChanged} />);
    fireEvent.click(screen.getByRole("button", { name: "Record opt-out" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Asked by phone" } });
    fireEvent.click(screen.getByRole("button", { name: "Record opt-out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not allowed");
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe("OperatorInboxTemplateReply", () => {
  const row = (name: string, label: string) => ({
    template_name: name,
    language_code: "en",
    label,
    body_text: `${label} wording`,
  });

  it("shows the exact wording and sends the chosen template", async () => {
    const onSend = vi.fn();
    templates.mockResolvedValueOnce({ data: [row("follow_up", "Follow up"), row("order_ready", "Order ready")], error: null });
    render(<OperatorInboxTemplateReply sending={false} onSend={onSend} />);
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "1" } });
    expect(screen.getByText("Order ready wording")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send template" }));
    expect(onSend).toHaveBeenCalledWith({
      name: "order_ready",
      language: "en",
      label: "Order ready",
      body: "Order ready wording",
    });
  });

  it.each([
    ["none are approved", { data: [], error: null }],
    ["Core does not have the list yet", { data: null, error: { message: "relation not found" } }],
  ])("shows nothing when %s", async (_name, result) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    templates.mockResolvedValueOnce(result);
    const view = render(<OperatorInboxTemplateReply sending={false} onSend={vi.fn()} />);
    await act(async () => {});
    expect(view.container).toBeEmptyDOMElement();
  });
});
