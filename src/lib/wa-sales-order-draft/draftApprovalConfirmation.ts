import { supabase } from "@/integrations/supabase/client";
import type { SalesOrderDraftBundle } from "./types";

/** What Core needs resolved before a message may become an order. Address and payment terms can follow later. */
const CONFIRMED_ORDER_FIELDS = ["client_identity", "product", "quantity", "unit_packaging", "moq_carton"] as const;

type Wa3ConfirmClient = {
  from(table: "whatsapp_potential_orders"): {
    select(columns: string): {
      eq(column: string, value: string): {
        maybeSingle(): PromiseLike<{ data: { source_message_id: string | null } | null; error: { message: string } | null }>;
      };
    };
  };
  rpc(name: "record_whatsapp_order_field_evidence", args: Record<string, unknown>): PromiseLike<{ error: { message: string } | null }>;
};

/**
 * Records that the approver checked the customer, products, quantities, packs and minimums of this draft.
 * Core keeps who confirmed what, and refuses the approval when any of the five is still open.
 */
export async function confirmSalesOrderDraftDetails(bundle: SalesOrderDraftBundle): Promise<void> {
  const potentialOrderId = bundle.draft.potential_order_id;
  if (!potentialOrderId) return;
  const client = supabase as unknown as Wa3ConfirmClient;
  const { data: potential, error } = await client
    .from("whatsapp_potential_orders")
    .select("source_message_id")
    .eq("id", potentialOrderId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!potential?.source_message_id) throw new Error("The WhatsApp message behind this draft could not be found.");

  const lines = bundle.lines.map((line) => ({
    product_id: line.product_id,
    quantity: line.operator_quantity ?? line.normalized_quantity ?? line.raw_quantity,
    unit: line.normalized_unit ?? line.raw_unit,
  }));
  const values: Record<(typeof CONFIRMED_ORDER_FIELDS)[number], unknown> = {
    client_identity: { company_id: bundle.draft.company_id },
    product: { product_ids: lines.map((line) => line.product_id) },
    quantity: { lines },
    unit_packaging: { units: lines.map((line) => line.unit) },
    moq_carton: { checked_by_approver: true, lines },
  };
  for (const field of CONFIRMED_ORDER_FIELDS) {
    const { error: confirmError } = await client.rpc("record_whatsapp_order_field_evidence", {
      p_potential_order_id: potentialOrderId,
      p_field_key: field,
      p_source_message_id: potential.source_message_id,
      p_evidence_key: `draft-approval:${bundle.draft.id}:${field}`,
      p_candidate_value: values[field],
      p_extraction_state: "operator_confirmation",
      p_metadata: { sales_order_draft_id: bundle.draft.id },
    });
    if (confirmError) throw new Error(confirmError.message);
  }
}

type Wa1CloseClient = {
  rpc(name: "transition_whatsapp_potential_order", args: Record<string, unknown>): PromiseLike<{ error: { message: string } | null }>;
};

/**
 * Marks the WhatsApp request as turned into an order, so it stops counting as overdue. The order already exists
 * when this runs: a failure here must never look like a failed approval, so it is reported, not thrown.
 */
export async function markPotentialOrderConverted(bundle: SalesOrderDraftBundle, actorId: string): Promise<boolean> {
  const { id, potential_order_id: potentialOrderId, promoted_order_id: orderId } = bundle.draft;
  if (!potentialOrderId || !orderId) return true;
  const { error } = await (supabase as unknown as Wa1CloseClient).rpc("transition_whatsapp_potential_order", {
    p_potential_order_id: potentialOrderId,
    p_to_state: "CONVERTED",
    p_owner_id: actorId,
    p_queue: null,
    p_next_action: "ORDER_CREATED",
    p_due_at: null,
    p_sales_order_draft_id: id,
    p_sales_order_id: orderId,
  });
  return !error;
}
