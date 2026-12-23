import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Whether Core currently lets us message a contact. Core enforces this on every send; Central only
 * shows it, so an unreadable policy leaves the composer usable and Core makes the decision.
 */
export type WhatsAppReplyPolicy = {
  contactId: string;
  optedOut: boolean;
  optedOutAt: string | null;
  windowExpiresAt: string | null;
  freeTextBlock: string | null;
};

type RpcResult = { data: unknown; error: { message?: string } | null };
type RpcInvoker = (name: string, args?: Record<string, unknown>) => PromiseLike<RpcResult>;

function rpcInvoker(supabase: SupabaseClient): RpcInvoker {
  // Generated database types intentionally lag the forward-only companion Core PR.
  return supabase.rpc.bind(supabase) as unknown as RpcInvoker;
}

function parsePolicy(data: unknown): WhatsAppReplyPolicy {
  const row = data as Record<string, unknown> | null;
  if (!row || typeof row !== "object" || typeof row.contact_id !== "string" || typeof row.opted_out !== "boolean") {
    throw new Error("REPLY_POLICY_SHAPE_UNEXPECTED");
  }
  const text = (value: unknown) => (typeof value === "string" && value ? value : null);
  return {
    contactId: row.contact_id,
    optedOut: row.opted_out,
    optedOutAt: text(row.opted_out_at),
    windowExpiresAt: text(row.window_expires_at),
    freeTextBlock: text(row.free_text_block),
  };
}

export async function fetchWhatsAppReplyPolicy(
  supabase: SupabaseClient,
  contactId: string,
): Promise<WhatsAppReplyPolicy> {
  const { data, error } = await rpcInvoker(supabase)("get_whatsapp_reply_policy_v1", { p_contact_id: contactId });
  if (error) throw new Error(error.message || "REPLY_POLICY_FAILED");
  return parsePolicy(data);
}

export async function recordWhatsAppContactConsent(
  supabase: SupabaseClient,
  input: { contactId: string; status: "OPTED_OUT" | "OPTED_IN"; reason: string },
): Promise<WhatsAppReplyPolicy> {
  const reason = input.reason.trim();
  if (reason.length < 5 || reason.length > 500) throw new Error("Give a reason of 5 to 500 characters.");
  const { data, error } = await rpcInvoker(supabase)("record_whatsapp_contact_consent_v1", {
    p_contact_id: input.contactId,
    p_consent_status: input.status,
    p_reason: reason,
  });
  if (error) throw new Error(error.message || "CONSENT_NOT_RECORDED");
  return parsePolicy(data);
}

/** A template WhatsApp has approved. Core only accepts templates on this list and sends the listed wording. */
export type WhatsAppReplyTemplate = { name: string; language: string; label: string; body: string };

export async function fetchWhatsAppReplyTemplates(supabase: SupabaseClient): Promise<WhatsAppReplyTemplate[]> {
  // Generated database types intentionally lag the forward-only companion Core PR.
  const { data, error } = await (supabase as unknown as SupabaseClient)
    .from("whatsapp_reply_templates")
    .select("template_name,language_code,label,body_text")
    .eq("is_active", true)
    .order("label");
  if (error) throw new Error(error.message || "REPLY_TEMPLATES_FAILED");
  return (data ?? []).map((row) => ({
    name: String(row.template_name),
    language: String(row.language_code),
    label: String(row.label),
    body: String(row.body_text),
  }));
}

const BLOCK_TEXT: Record<string, string> = {
  WA_CONTACT_OPTED_OUT: "This customer asked us to stop messaging. Replies are off until they agree again.",
  WA_SERVICE_WINDOW_CLOSED:
    "The 24-hour reply window has closed. You can reply once the customer writes again, or call them.",
  WA_TEMPLATE_NOT_APPROVED: "This template is no longer approved. It was not sent.",
};

export function replyBlockText(code: string): string {
  return BLOCK_TEXT[code] ?? `Core refused this reply (${code}).`;
}

/** Null when there is nothing blocking a reply, or the window has not closed yet. */
export function activeReplyBlock(policy: WhatsAppReplyPolicy | null, now = Date.now()): string | null {
  if (!policy) return null;
  if (policy.freeTextBlock) return policy.freeTextBlock;
  if (policy.optedOut) return "WA_CONTACT_OPTED_OUT";
  if (policy.windowExpiresAt && Date.parse(policy.windowExpiresAt) <= now) return "WA_SERVICE_WINDOW_CLOSED";
  return null;
}

/**
 * A failed call to the reply function usually leaves the outcome unknown. This returns a message only
 * when the response proves nothing was sent and nothing is still queued; otherwise null.
 */
export async function definiteReplyRefusal(error: unknown): Promise<string | null> {
  const context = (error as { context?: unknown } | null)?.context;
  if (!context || typeof (context as { clone?: unknown }).clone !== "function") return null;
  try {
    const response = context as Response;
    const body = (await response.clone().json()) as { error?: unknown; status?: unknown } | null;
    const code = typeof body?.error === "string" ? body.error.trim() : "";
    if (!code) return null;
    if (response.status === 403 && /^WA[A-Z0-9]*_[A-Z0-9_]+$/.test(code)) return replyBlockText(code);
    if (response.status === 502 && body?.status === "FAILED_FINAL") return "WhatsApp rejected this reply. It was not sent.";
  } catch {
    // An unreadable body proves nothing.
  }
  return null;
}
