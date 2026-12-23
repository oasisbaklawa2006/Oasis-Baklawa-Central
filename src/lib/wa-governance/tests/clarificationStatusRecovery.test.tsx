import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SuggestedOrdersTab from "@/components/warroom/SuggestedOrdersTab";
import { supabase } from "@/integrations/supabase/client";
import suggested from "../../../components/warroom/SuggestedOrdersTab.tsx?raw";
import { toast } from "sonner";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn(), functions: { invoke: (...args: unknown[]) => invoke(...args) } },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "wa-operator" } }) }));
vi.mock("@/hooks/useWhatsAppPermissions", () => ({ useWhatsAppPermissions: () => ({ has: () => true }) }));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

const sampleRow = {
  id: "suggestion-test-id",
  created_at: new Date().toISOString(),
  sender_phone: "919876543210",
  sender_name: "Test customer",
  extracted_business_name: "Test customer",
  extracted_items: [{ product_name: "Baklava", quantity: null, unit: null, notes: "ambiguous" }],
  extracted_delivery_date: null,
  extracted_notes: null,
  ai_confidence: 0.5,
  ai_model: null,
  source_image_url: null,
  source_text: "Need baklava",
  matched_company_id: null,
  shadow_client_id: null,
  promoted_order_id: null,
  rejection_reason: null,
  status: "pending_review",
};
const packetTime = sampleRow.created_at;
const updateResult = vi.fn();
let packetRows = [{ id: "packet-1", contact_id: "contact-1", last_message_at: packetTime }];
let suggestionSequence = 0;

function showSuggestions() {
  return render(createElement(MemoryRouter, null,
    createElement(SuggestedOrdersTab, { activeCompanies: [] }),
  ));
}

async function expandSuggestion() {
  fireEvent.click(await screen.findByRole("button", { name: "Expand" }));
}

beforeEach(() => {
  vi.resetAllMocks();
  sampleRow.id = `suggestion-test-id-${++suggestionSequence}`;
  packetRows = [{ id: "packet-1", contact_id: "contact-1", last_message_at: packetTime }];
  invoke.mockResolvedValue({ data: { success: true }, error: null });
  updateResult.mockResolvedValue({
    data: [{ id: sampleRow.id, status: "needs_clarification" }],
    error: null,
  });
  vi.mocked(supabase.from).mockImplementation(((table: string) => {
    let isUpdate = false;
    const q: Record<string, unknown> = {};
    q.select = vi.fn(() => isUpdate ? updateResult() : q);
    q.eq = vi.fn(() => q);
    q.in = vi.fn(() => q);
    q.order = vi.fn(() => q);
    q.limit = vi.fn(() => {
      if (table === "suggested_orders") return Promise.resolve({ data: [sampleRow], error: null });
      if (table === "whatsapp_contacts") return Promise.resolve({ data: [{ id: "contact-1", phone_number: "919876543210" }], error: null });
      if (table === "whatsapp_message_packets") return Promise.resolve({ data: packetRows, error: null });
      return Promise.resolve({ data: [], error: null });
    });
    q.update = vi.fn(() => { isUpdate = true; return q; });
    return q as unknown as ReturnType<typeof supabase.from>;
  }) as typeof supabase.from);
});

afterEach(cleanup);

describe("Suggested Orders governed clarification reply", () => {
  it("preserves an accepted reply and retries only the status write", async () => {
    updateResult
      .mockResolvedValueOnce({ data: null, error: { message: "Write temporarily unavailable" } })
      .mockResolvedValueOnce({ data: [{ id: sampleRow.id, status: "needs_clarification" }], error: null });
    showSuggestions();
    await expandSuggestion();
    fireEvent.click(await screen.findByRole("button", { name: "Request Clarification" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Clarification message" }), {
      target: { value: "CUSTOM ACCEPTED MESSAGE FOR TEST" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Send" }));

    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith("whatsapp-operator-reply", {
      body: expect.objectContaining({
        packet_id: "packet-1",
        contact_id: "contact-1",
        phone_number: "919876543210",
        message: "CUSTOM ACCEPTED MESSAGE FOR TEST",
        idempotency_key: expect.any(String),
        potential_order_id: null,
      }),
    });
    await waitFor(() => expect(updateResult).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Retry only after reconciliation")));
    expect(screen.getByRole("textbox", { name: "Clarification message" })).toHaveValue("CUSTOM ACCEPTED MESSAGE FOR TEST");
    expect(screen.getByRole("textbox", { name: "Clarification message" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Retry status update only" }));
    await waitFor(() => expect(updateResult).toHaveBeenCalledTimes(2));
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("suggestion updated"));
  });

  it.each(["FAILED_RETRYABLE", "FAILED_FINAL", undefined])("prevents re-send when Core reports provider rejection: %s", async (status) => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: Object.assign(new Error("Function returned 502"), {
        context: new Response(JSON.stringify({ success: false, status, error: "Provider rejected reply" }), { status: 502 }),
      }),
    });
    showSuggestions();
    await expandSuggestion();
    fireEvent.click(await screen.findByRole("button", { name: "Request Clarification" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Send" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Provider rejected reply")));
    expect(screen.getByRole("button", { name: "Confirm & Send" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Clarification message" })).toBeDisabled();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(updateResult).not.toHaveBeenCalled();
  });

  it("fails closed when multiple packets match and never invokes a send", async () => {
    packetRows = [
      { id: "packet-1", contact_id: "contact-1", last_message_at: packetTime },
      { id: "packet-2", contact_id: "contact-1", last_message_at: packetTime },
    ];
    vi.mocked(supabase.from).mockImplementation(((table: string) => {
      const q: Record<string, unknown> = {
        select: vi.fn(() => q),
        eq: vi.fn(() => q),
        in: vi.fn(() => q),
        order: vi.fn(() => q),
        limit: vi.fn(() => table === "suggested_orders"
          ? Promise.resolve({ data: [{ ...sampleRow, id: "ambiguous-packet-suggestion" }], error: null })
          : table === "whatsapp_contacts"
            ? Promise.resolve({ data: [{ id: "contact-1", phone_number: "919876543210" }], error: null })
            : Promise.resolve({ data: [
              { id: "packet-1", contact_id: "contact-1", last_message_at: packetTime },
              { id: "packet-2", contact_id: "contact-1", last_message_at: packetTime },
            ], error: null })),
        update: vi.fn(() => q),
      };
      return q as unknown as ReturnType<typeof supabase.from>;
    }) as typeof supabase.from);
    showSuggestions();
    await expandSuggestion();
    fireEvent.click(await screen.findByRole("button", { name: "Request Clarification" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Send" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("unique matching conversation")));
    expect(invoke).not.toHaveBeenCalled();
  });

  it("blocks retry after an unknown provider acceptance", async () => {
    invoke.mockResolvedValue({
      data: { success: false, status: "ACCEPTANCE_UNKNOWN", error: "reconciliation pending" },
      error: null,
    });
    showSuggestions();
    await expandSuggestion();
    fireEvent.click(await screen.findByRole("button", { name: "Request Clarification" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Send" }));
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("acceptance is unconfirmed")));
    expect(screen.getByRole("button", { name: "Confirm & Send" })).toBeDisabled();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(updateResult).not.toHaveBeenCalled();
  });

  it("blocks a duplicate send after remount while the first reply is in flight", async () => {
    let resolveReply: ((value: { data: { success: boolean }; error: null }) => void) | undefined;
    invoke.mockImplementationOnce(() => new Promise((resolve) => {
      resolveReply = resolve as (value: { data: { success: boolean }; error: null }) => void;
    }));

    showSuggestions();
    await expandSuggestion();
    fireEvent.click(await screen.findByRole("button", { name: "Request Clarification" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm & Send" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));

    cleanup();
    showSuggestions();
    await expandSuggestion();
    fireEvent.click(await screen.findByRole("button", { name: "Request Clarification" }));
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("still in progress"));
    expect(invoke).toHaveBeenCalledTimes(1);

    resolveReply?.({ data: { success: true }, error: null });
    await waitFor(() => expect(updateResult).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("does not reference the retired direct-send helper", () => {
    expect(suggested).not.toContain("sendWhatsAppMessage");
    expect(suggested).not.toContain('invoke("send-whatsapp"');
    expect(suggested).toContain('invoke("whatsapp-operator-reply"');
  });
});
