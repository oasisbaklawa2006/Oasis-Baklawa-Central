import { describe, expect, it, vi } from "vitest";
import { OrderPriorityOwnerSlaActionBlockedError } from "../orderPriorityOwnerSlaTypes";
import { overrideOrderPriority, reassignOrderOwner } from "../orderPriorityOwnerSlaActions";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const owner = { orderId: "order-1", toUserId: "user-2", reason: " handoff ", idempotencyKey: "idem-key-1" };
const priority = { orderId: "order-1", dispatchUrgency: "panic" as const, reason: "festival rush", idempotencyKey: "idem-key-2" };
const answering = (result: { data: unknown; error: { code?: string; message?: string } | null }) => ({ rpc: vi.fn().mockResolvedValue(result) });

describe("Point74 order priority and owner actions", () => {
  it("sends the owner change to Core with the reason and key", async () => {
    const client = answering({ data: { ok: true }, error: null });
    await reassignOrderOwner(owner, client);
    expect(client.rpc).toHaveBeenCalledWith("reassign_order_owner_v1", {
      p_order_id: "order-1", p_to_user_id: "user-2", p_reason: "handoff", p_idempotency_key: "idem-key-1",
    });
  });

  it("sends the priority change to Core with the reason and key", async () => {
    const client = answering({ data: { ok: true }, error: null });
    await overrideOrderPriority(priority, client);
    expect(client.rpc).toHaveBeenCalledWith("override_order_priority_v1", {
      p_order_id: "order-1", p_dispatch_urgency: "panic", p_reason: "festival rush", p_idempotency_key: "idem-key-2",
    });
  });

  it("stays blocked where Core does not have the function yet", async () => {
    const absent = answering({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    await expect(reassignOrderOwner(owner, absent)).rejects.toBeInstanceOf(OrderPriorityOwnerSlaActionBlockedError);
    await expect(overrideOrderPriority(priority, absent)).rejects.toMatchObject({ code: "CORE_PREREQUISITE_OVERRIDE_ORDER_PRIORITY_V1" });
  });

  it("explains a refusal and never treats an unclear answer as saved", async () => {
    await expect(reassignOrderOwner(owner, answering({ data: null, error: { code: "22023", message: "ORDER_OWNER_NOT_STAFF" } })))
      .rejects.toThrow("not active staff");
    await expect(overrideOrderPriority(priority, answering({ data: null, error: null }))).rejects.toThrow("could not be confirmed");
  });
});
