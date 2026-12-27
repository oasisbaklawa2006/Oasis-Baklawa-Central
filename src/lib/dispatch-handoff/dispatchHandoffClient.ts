/**
 * Moves packed goods from Ready Goods to Dispatch.
 *
 * Core keeps two books: store stock (issue and acknowledge) and dispatch custody (declare, receive, accept). On the
 * floor that is one movement with two people, so each side gets one button and this client writes both books in order.
 * Core refuses when the same person hands over and receives.
 */
import { dispatchDb, dispatchGovernedRpc } from "@/lib/dispatchGovernedRpc";
import { factoryOrderLineReference } from "@/lib/rgs/factoryOrderLineage";
import { coreErrorText } from "@/lib/coreErrorText";

export interface HandoffLine {
  id: string;
  order_item_id: string;
  product_code: string;
  batch_lot: string | null;
  uom: string;
  declared_qty: number;
  physically_received_qty: number;
  accepted_qty: number;
  held_qty: number;
  rejected_qty: number;
}

export interface Handoff {
  id: string;
  handoff_number: string;
  source_department: string;
  status: string;
  issued_by: string | null;
  lines: HandoffLine[];
}

export interface ConsignmentLine {
  id: string;
  order_item_id: string;
  product_code: string;
  uom: string;
  selected_qty: number;
  accepted_ready_qty: number;
  product: { name: string } | null;
}

export interface OpenConsignment {
  id: string;
  consignment_number: string;
  status: string;
  order_id: string;
  order: { order_number: string | null; company: { business_name: string } | null } | null;
  lines: ConsignmentLine[];
  handoffs: Handoff[];
}

const FINISHED_CONSIGNMENTS = new Set(["dispatched", "delivery_exception", "delivered", "closed", "cancelled"]);
const DEAD_HANDOFFS = new Set(["rejected", "cancelled"]);
const RECEIVABLE_HANDOFFS = new Set(["declared_ready", "pickup_acknowledged", "receiving"]);
const EPSILON = 0.0001;

const num = (value: unknown): number => Number(value ?? 0);
const settled = (line: HandoffLine): number => num(line.accepted_qty) + num(line.held_qty) + num(line.rejected_qty);

/** What Ready Goods still has to hand over on one line. Mirrors Core's own limit. */
export function quantityToHandOver(consignment: OpenConsignment, line: ConsignmentLine): number {
  const onTheWay = consignment.handoffs
    .filter((handoff) => !DEAD_HANDOFFS.has(handoff.status))
    .flatMap((handoff) => handoff.lines)
    .filter((handoffLine) => handoffLine.order_item_id === line.order_item_id && settled(handoffLine) < num(handoffLine.declared_qty) - EPSILON)
    .reduce((total, handoffLine) => total + num(handoffLine.declared_qty), 0);
  return Math.max(num(line.selected_qty) - num(line.accepted_ready_qty) - onTheWay, 0);
}

export const receivableHandoffs = (consignment: OpenConsignment): Handoff[] =>
  consignment.handoffs.filter((handoff) => RECEIVABLE_HANDOFFS.has(handoff.status));

export async function loadOpenConsignments(): Promise<OpenConsignment[]> {
  const { data, error } = await dispatchDb
    .from<OpenConsignment>("b2b_dispatch_consignments")
    .select(
      "id, consignment_number, status, order_id, order:orders(order_number, company:companies(business_name)), " +
        "lines:b2b_dispatch_consignment_lines(id, order_item_id, product_code, uom, selected_qty, accepted_ready_qty, product:products(name)), " +
        "handoffs:b2b_dispatch_handoffs(id, handoff_number, source_department, status, issued_by, " +
        "lines:b2b_dispatch_handoff_lines(id, order_item_id, product_code, batch_lot, uom, declared_qty, physically_received_qty, accepted_qty, held_qty, rejected_qty))",
    )
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(coreErrorText(error, "Could not load the shipments."));
  return (data ?? []).filter((row) => !FINISHED_CONSIGNMENTS.has(row.status));
}

async function call(fn: string, args: Record<string, unknown>, fallback: string): Promise<void> {
  const { error } = await dispatchGovernedRpc.rpc(fn, args);
  if (error) throw new Error(coreErrorText(error, fallback));
}

interface HeldReservation {
  id: string;
  demand_reference: string | null;
  reserved_qty: number;
  order_conversion_v1: Record<string, unknown> | null;
}

/** Order units to sealed packs, using the conversion Core froze on the reservation. */
export function packsForQuantity(quantity: number, conversion: Record<string, unknown> | null): number {
  const commercial = num(conversion?.commercial_quantity);
  const packs = num(conversion?.primary_pack_count);
  if (conversion?.conversion_status !== "CONFIRMED" || commercial <= 0 || packs <= 0) return quantity;
  return Math.ceil((quantity * packs) / commercial - EPSILON);
}

/**
 * Ready Goods hands everything still open on a consignment to Dispatch.
 * Every step carries an id made from the consignment and its handoff count, so pressing again after a lost answer
 * repeats nothing.
 */
export async function handOverToDispatch(consignment: OpenConsignment, batchByOrderItem: Record<string, string | null>): Promise<void> {
  const lines = consignment.lines
    .map((line) => ({ line, quantity: quantityToHandOver(consignment, line) }))
    .filter(({ quantity }) => quantity > EPSILON);
  if (lines.length === 0) throw new Error("Everything on this shipment has already been handed over.");

  const { data, error } = await dispatchDb
    .from<HeldReservation>("inventory_reservations")
    .select("id, demand_reference, reserved_qty, order_conversion_v1")
    .eq("order_id", consignment.order_id);
  if (error) throw new Error(coreErrorText(error, "Could not read the stock held for this order."));

  const key = `handover:${consignment.id}:${consignment.handoffs.length + 1}`;
  const planned = lines.map(({ line, quantity }) => {
    const reservation = (data ?? []).find((row) => row.demand_reference === factoryOrderLineReference(line.order_item_id));
    const packs = reservation ? packsForQuantity(quantity, reservation.order_conversion_v1) : 0;
    return { line, quantity, reservation, issue: reservation ? Math.min(packs, num(reservation.reserved_qty)) : 0 };
  });
  for (const { line, reservation, issue } of planned) {
    if (!reservation || issue <= 0) continue;
    await call(
      "issue_rgs_stock",
      {
        p_reservation_id: reservation.id,
        p_issue_qty: issue,
        p_destination_type: "b2b",
        p_destination_reference: consignment.consignment_number,
        p_correlation_id: `${key}:issue:${line.order_item_id}`,
      },
      `Could not take ${line.product?.name ?? line.product_code} out of stock.`,
    );
  }
  await call(
    "declare_b2b_dispatch_source_handoff",
    {
      p_consignment_id: consignment.id,
      p_source_department: "RGS",
      p_source_location: "FINISHED_GOODS",
      p_lines: planned.map(({ line, quantity }) => ({
        order_item_id: line.order_item_id,
        declared_qty: quantity,
        batch_lot: batchByOrderItem[line.order_item_id] ?? null,
      })),
      p_correlation_id: key,
    },
    "Could not hand the goods to Dispatch.",
  );
}

export interface ReceivedLine {
  order_item_id: string;
  received: number;
  rejected: number;
}

/** Dispatch counts what arrived. Anything received and not refused is accepted. */
export async function receiveHandoff(consignment: OpenConsignment, handoff: Handoff, received: ReceivedLine[]): Promise<void> {
  const signature = received.map((line) => `${line.received}/${line.rejected}`).join(",");
  await call(
    "record_b2b_dispatch_handoff_receipt",
    {
      p_handoff_id: handoff.id,
      p_lines: received.map((line) => ({ order_item_id: line.order_item_id, physically_received_qty: line.received })),
      p_correlation_id: `receive:${handoff.id}:${signature}`,
    },
    "Could not record what arrived.",
  );
  await call(
    "accept_b2b_dispatch_handoff",
    {
      p_handoff_id: handoff.id,
      p_lines: received.map((line) => ({
        order_item_id: line.order_item_id,
        accepted_qty: Math.max(line.received - line.rejected, 0),
        held_qty: 0,
        rejected_qty: line.rejected,
      })),
      p_correlation_id: `accept:${handoff.id}:${signature}`,
    },
    "The count was saved, but the goods could not be accepted. Press again.",
  );
  await acknowledgeStoreIssues(consignment, handoff, received);
}

/** Closes the store's side. Goods are already in Dispatch custody, so a failure here is left for the store to close. */
async function acknowledgeStoreIssues(consignment: OpenConsignment, handoff: Handoff, received: ReceivedLine[]): Promise<void> {
  if (handoff.source_department !== "RGS") return;
  const { data } = await dispatchDb
    .from<{ id: string; issued_qty: number; status: string; reservation: { demand_reference: string | null; order_conversion_v1: Record<string, unknown> | null } | null }>("rgs_issue_events")
    .select("id, issued_qty, status, reservation:inventory_reservations(demand_reference, order_conversion_v1)")
    .eq("destination_reference", consignment.consignment_number)
    .eq("status", "issued");
  for (const issue of data ?? []) {
    const line = received.find((row) => issue.reservation?.demand_reference === factoryOrderLineReference(row.order_item_id));
    if (!line) continue;
    await dispatchGovernedRpc.rpc("acknowledge_rgs_issue", {
      p_issue_id: issue.id,
      p_acknowledged_qty: Math.min(packsForQuantity(line.received, issue.reservation?.order_conversion_v1 ?? null), num(issue.issued_qty)),
      p_correlation_id: `ack:${handoff.id}:${issue.id}`,
    });
  }
}
