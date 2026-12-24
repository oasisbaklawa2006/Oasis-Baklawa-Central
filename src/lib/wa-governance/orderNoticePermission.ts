import type { SupabaseClient } from "@supabase/supabase-js";

/** Whether this case's customer agreed to automatic WhatsApp order updates. Core decides on every send. */
export type OrderNoticePermission = {
  caseId: string;
  status: string | null;
  recordedAt: string | null;
  reason: string | null;
  authorizedUntil: string | null;
};

export const ORDER_NOTICE_METHODS = [
  { value: "WHATSAPP", label: "On WhatsApp" },
  { value: "PHONE_CALL", label: "Phone call" },
  { value: "EMAIL", label: "Email" },
  { value: "IN_PERSON", label: "In person" },
] as const;
export type OrderNoticeMethod = (typeof ORDER_NOTICE_METHODS)[number]["value"];

const ERROR_TEXT: Record<string, string> = {
  WA_NOTICE_CUSTOMER_NOT_CONFIRMED: "Confirm this customer in step 1 first. Nothing was saved.",
  WA_NOTICE_SALES_ORDER_AUTHORITY_REQUIRED:
    "Confirm this customer in step 1 with “sales order” allowed first. Nothing was saved.",
  WA_CONTACT_OPTED_OUT: "This customer asked us to stop messaging. Nothing was saved.",
  WA_CONSENT_AUTHORITY_REQUIRED: "You don't have permission to record this. Nothing was saved.",
};

type RpcResult = { data: unknown; error: { message?: string } | null };

async function permissionRpc(
  supabase: SupabaseClient,
  name: string,
  args: Record<string, unknown>,
): Promise<OrderNoticePermission> {
  // Generated database types intentionally lag the forward-only companion Core PR.
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    name: string,
    args: Record<string, unknown>,
  ) => PromiseLike<RpcResult>;
  const { data, error } = await rpc(name, args);
  if (error) throw new Error(ERROR_TEXT[error.message ?? ""] ?? (error.message || "ORDER_NOTICE_PERMISSION_FAILED"));
  const row = data as Record<string, unknown> | null;
  if (!row || typeof row !== "object" || typeof row.case_id !== "string") {
    throw new Error("ORDER_NOTICE_PERMISSION_SHAPE_UNEXPECTED");
  }
  const text = (value: unknown) => (typeof value === "string" && value ? value : null);
  return {
    caseId: row.case_id,
    status: text(row.status),
    recordedAt: text(row.recorded_at),
    reason: text(row.reason),
    authorizedUntil: text(row.authorized_until),
  };
}

export function fetchOrderNoticePermission(supabase: SupabaseClient, caseId: string) {
  return permissionRpc(supabase, "get_whatsapp_order_notice_permission_v1", { p_case_id: caseId });
}

export function recordOrderNoticePermission(
  supabase: SupabaseClient,
  input: { caseId: string; status: "OPTED_IN" | "OPTED_OUT"; method: OrderNoticeMethod; note: string },
) {
  return permissionRpc(supabase, "record_whatsapp_order_notice_permission_v1", {
    p_case_id: input.caseId,
    p_status: input.status,
    p_method: input.method,
    p_note: input.note.trim(),
  });
}
