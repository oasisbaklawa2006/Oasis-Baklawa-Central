import { describe, expect, it, vi } from "vitest";
import { listSupportMessages, listTicketsAwaitingReply, postSupportReply } from "../supportConversationContract";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const TICKET = "11111111-1111-4111-8111-111111111111";
const MESSAGE = "22222222-2222-4222-8222-222222222222";
const answering = (data: unknown, error: { code?: string; message?: string } | null = null) => ({ rpc: vi.fn().mockResolvedValue({ data, error }) });
const row = { message_id: MESSAGE, author_kind: "buyer", author_name: "Asha", body: "Where is it?", created_at: "2026-12-24T10:00:00Z" };

describe("support conversation contract", () => {
  it("reads messages and marks the customer's own", async () => {
    const result = await listSupportMessages(answering([row, { ...row, author_kind: "staff" }]), TICKET);
    expect(result).toMatchObject({ ok: true, value: [{ fromCustomer: true, body: "Where is it?" }, { fromCustomer: false }] });
  });

  it("refuses a partial conversation", async () => {
    expect(await listSupportMessages(answering([row, { ...row, body: null }]), TICKET)).toEqual({ ok: false, failure: "unknown" });
  });

  it("lists only tickets where the customer wrote last", async () => {
    const result = await listTicketsAwaitingReply(answering([{ ticket_id: TICKET, last_author_kind: "buyer" }, { ticket_id: MESSAGE, last_author_kind: "staff" }]));
    expect(result).toEqual({ ok: true, value: new Set([TICKET]) });
  });

  it("sends the trimmed reply with its key and names a closed ticket", async () => {
    const client = answering([{ message_id: MESSAGE, is_duplicate_submission: false }]);
    expect(await postSupportReply(client, TICKET, " On its way ", "key-1")).toEqual({ ok: true, value: null });
    expect(client.rpc).toHaveBeenCalledWith("staff_support_post_message_v1", { p_ticket_id: TICKET, p_body: "On its way", p_idempotency_key: "key-1" });
    expect(await postSupportReply(answering(null, { code: "22023", message: "SUPPORT_TICKET_CLOSED" }), TICKET, "x", "k")).toEqual({ ok: false, failure: "closed" });
  });
});
