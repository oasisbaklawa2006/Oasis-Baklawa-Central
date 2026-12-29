import type { SupabaseClient } from "@supabase/supabase-js";

type RpcResult = { data: unknown; error: { message?: string } | null };
type RpcInvoker = (name: string, args?: Record<string, unknown>) => PromiseLike<RpcResult>;

function rpcInvoker(supabase: SupabaseClient): RpcInvoker {
  // Generated database types intentionally lag the forward-only companion Core PR.
  return supabase.rpc.bind(supabase) as unknown as RpcInvoker;
}

/** Core owns the write: save_whatsapp_company_contact_v1. */
export async function saveWhatsAppCompanyContact(
  supabase: SupabaseClient,
  input: { packetId: string; companyId: string; contactName: string },
): Promise<void> {
  const packet = await supabase
    .from("whatsapp_message_packets")
    .select("contact_id")
    .eq("id", input.packetId)
    .single<{ contact_id: string }>();
  if (packet.error) throw new Error("Could not find who sent this message.");
  const { error } = await rpcInvoker(supabase)("save_whatsapp_company_contact_v1", {
    p_contact_id: packet.data.contact_id,
    p_company_id: input.companyId,
    p_contact_name: input.contactName.trim(),
  });
  if (error) throw new Error(error.message);
}
