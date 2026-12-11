/**
 * Maps real order priority/owner/SLA facts (src/lib/order-priority-owner-sla,
 * Point74 -- already a live, tested projection over the `orders` table) into
 * AttentionItem[] for the H01 attention strip. This is the first of several
 * domains (finance hold, production blocker, stock/reservation risk,
 * packing/dispatch/gate exception, WhatsApp/support SLA) the strip is meant
 * to aggregate; the others are not wired yet -- see useAttentionItems.ts.
 *
 * Only orders whose own dispatch priority is "panic" or whose own SLA is
 * already overdue are surfaced; this is a read of the record's existing
 * workflow state, not an invented threshold.
 */

import type { OrderPriorityOwnerSlaFacts } from "@/lib/order-priority-owner-sla/orderPriorityOwnerSlaTypes";
import type { AttentionItem } from "./attentionStrip";

export interface OrderDispatchAttentionInput {
  facts: OrderPriorityOwnerSlaFacts;
  /** Core-owned ops_triage_items.id. Order ids are never used as UI item identity. */
  triageItemId: string | null;
  orderNumber: string | null;
  createdAt: string | null;
}

function orderRecordLabel(orderId: string, orderNumber: string | null): string {
  return orderNumber ?? `Order ${orderId.slice(0, 8)}`;
}

function dispatchReason(facts: OrderPriorityOwnerSlaFacts): string {
  const parts: string[] = [];
  if (facts.priority.band === "panic") parts.push("Panic dispatch priority");
  if (facts.sla.overdue) parts.push("Dispatch SLA breached");
  return parts.length > 0 ? parts.join(" · ") : "Dispatch priority review";
}

export function needsDispatchAttention(input: OrderDispatchAttentionInput): boolean {
  return Boolean(input.triageItemId?.trim()) && needsOrderDispatchAttention(input.facts);
}

export function mapOrderDispatchFactsToAttentionItem(input: OrderDispatchAttentionInput): AttentionItem | null {
  const { triageItemId } = input;
  if (!triageItemId?.trim() || !needsOrderDispatchAttention(input.facts)) return null;
  return { ...mapDispatchDisplayFacts(input), id: triageItemId, triageItemId };
}

/** Real order facts are not Core producer rows. The display key is never a snooze identity. */
type OrderOnlyInput = Omit<OrderDispatchAttentionInput, "triageItemId">;

function needsOrderDispatchAttention(facts: OrderPriorityOwnerSlaFacts): boolean {
  return facts.priority.band === "panic" || facts.sla.overdue;
}

function mapDispatchDisplayFacts({ facts, orderNumber, createdAt }: OrderOnlyInput): AttentionItem {
  const ownerId = facts.owner.userId ?? "unassigned";
  const ownerLabel = facts.owner.displayName ?? facts.owner.userId ?? "Unassigned";

  return {
    id: `order-dispatch:${facts.orderId}`,
    kind: "dispatch_exception",
    recordLabel: orderRecordLabel(facts.orderId, orderNumber),
    reason: dispatchReason(facts),
    accountableOwnerId: ownerId,
    accountableOwnerLabel: ownerLabel,
    hardStop: facts.priority.band === "panic",
    slaBreached: facts.sla.overdue,
    dueAt: facts.sla.dueDate,
    openedAt: createdAt ?? facts.fetchedAt,
    newlyAssigned: false,
    primaryAction: { label: "Open order", to: `/admin/order-management?orderId=${facts.orderId}` },
  };
}

export function mapOrderDispatchFactsToAttentionItems(
  inputs: OrderDispatchAttentionInput[],
): AttentionItem[] {
  return inputs
    .filter(needsDispatchAttention)
    .map(mapOrderDispatchFactsToAttentionItem)
    .filter((item): item is AttentionItem => item !== null);
}

/** Preserve the existing order warning feed while the Core producer read contract is unavailable.
 * Only panic / breached orders are surfaced; they cannot be hidden by Skip or persistent snooze.
 */
export function mapOrderDispatchDisplayItems(inputs: OrderOnlyInput[]): AttentionItem[] {
  return inputs.filter(({ facts }) => needsOrderDispatchAttention(facts)).map(mapDispatchDisplayFacts);
}
