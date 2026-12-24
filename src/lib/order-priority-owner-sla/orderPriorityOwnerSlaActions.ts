import { callCoreRpc, defaultCoreRpcClient, isRpcUnavailable, type CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import { describeOrderChangeError } from "@/lib/order-authority/orderAmendmentAuthorityClient";
import {
  OrderPriorityOwnerSlaActionBlockedError,
  POINT74_CORE_PREREQUISITES,
  type OrderPriorityOwnerSlaActionCode,
} from "./orderPriorityOwnerSlaTypes";

export interface ReassignOrderOwnerInput {
  orderId: string;
  toUserId: string;
  reason: string;
  idempotencyKey: string;
}

export interface OverrideOrderPriorityInput {
  orderId: string;
  dispatchUrgency: "panic" | "standard";
  reason: string;
  idempotencyKey: string;
}

async function run(client: CoreRpcClient, rpc: string, args: Record<string, unknown>, absent: OrderPriorityOwnerSlaActionCode): Promise<void> {
  const { data, error } = await callCoreRpc(client, rpc, args);
  if (isRpcUnavailable(error)) {
    throw new OrderPriorityOwnerSlaActionBlockedError(absent, `This change is not available in this environment yet (${rpc}).`);
  }
  if (error) {
    throw new Error(describeOrderChangeError(error.message ?? "") ?? "The change could not be confirmed. Reload the order before trying again.");
  }
  if ((data as { ok?: unknown } | null)?.ok !== true) {
    throw new Error("The change could not be confirmed. Reload the order before trying again.");
  }
}

/** Core records who changed the owner, the reason and the previous owner. */
export function reassignOrderOwner(input: ReassignOrderOwnerInput, client: CoreRpcClient = defaultCoreRpcClient()): Promise<void> {
  return run(client, POINT74_CORE_PREREQUISITES.reassignOrderOwnerV1, {
    p_order_id: input.orderId,
    p_to_user_id: input.toUserId,
    p_reason: input.reason.trim(),
    p_idempotency_key: input.idempotencyKey,
  }, "CORE_PREREQUISITE_REASSIGN_ORDER_OWNER_V1");
}

/** Core records who changed the priority, the reason and the previous value. */
export function overrideOrderPriority(input: OverrideOrderPriorityInput, client: CoreRpcClient = defaultCoreRpcClient()): Promise<void> {
  return run(client, POINT74_CORE_PREREQUISITES.overrideOrderPriorityV1, {
    p_order_id: input.orderId,
    p_dispatch_urgency: input.dispatchUrgency,
    p_reason: input.reason.trim(),
    p_idempotency_key: input.idempotencyKey,
  }, "CORE_PREREQUISITE_OVERRIDE_ORDER_PRIORITY_V1");
}
