/** Thin client adapters for already-migrated Core RPC contracts. These calls only read floor projections or invoke the server-owned snooze lifecycle. */
type RpcResult<T> = { data: T | null; error: { message?: string } | null };
type RpcClient = { rpc: (name: string, args?: Record<string, unknown>) => Promise<RpcResult<unknown>> };

export interface TriageSnooze {
  item_id: string;
  snoozed_until: string;
}

export interface FloorPackingEvent {
  event_type: "packing_ok";
  source_id: string;
  occurred_at: string;
  acknowledged_at: string | null;
}

export interface FloorReadyToCollectEvent {
  event_type: "ready_to_collect";
  source_id: string;
  occurred_at: string;
  acknowledged_at: string | null;
  status: string;
}

export interface PackingSlaClock {
  started_at: string;
  target_at: string | null;
  due_at: string | null;
}

function errorText(error: { message?: string } | null): string | null {
  return error ? error.message || "Governed Core request failed." : null;
}

export async function listMyOpsTriageSnoozes(client: RpcClient): Promise<{ data: TriageSnooze[]; error: string | null }> {
  const result = await client.rpc("list_my_ops_triage_snoozes_v1");
  return { data: (result.data as TriageSnooze[] | null) ?? [], error: errorText(result.error) };
}

export async function snoozeOpsTriageItem(client: RpcClient, itemId: string, until: string): Promise<string | null> {
  if (!itemId.trim() || !until.trim()) return "A Core triage item ID and snooze expiry are required.";
  const result = await client.rpc("snooze_ops_triage_item_v1", { p_item_id: itemId, p_until: until });
  return errorText(result.error);
}

export async function recallOpsTriageItem(client: RpcClient, itemId: string, actorId?: string): Promise<string | null> {
  if (!itemId.trim()) return "A Core triage item ID is required.";
  const result = await client.rpc("recall_ops_triage_item_v1", {
    p_item_id: itemId,
    p_actor_id: actorId ?? null,
  });
  return errorText(result.error);
}

export async function readPackingOk(client: RpcClient, issueId: string): Promise<{ data: FloorPackingEvent[]; error: string | null }> {
  const result = await client.rpc("floor_packing_ok_v1", { p_issue_id: issueId });
  return { data: (result.data as FloorPackingEvent[] | null) ?? [], error: errorText(result.error) };
}

export async function readReadyToCollect(client: RpcClient, handoffId: string): Promise<{ data: FloorReadyToCollectEvent[]; error: string | null }> {
  const result = await client.rpc("floor_ready_to_collect_v1", { p_handoff_id: handoffId });
  return { data: (result.data as FloorReadyToCollectEvent[] | null) ?? [], error: errorText(result.error) };
}

export async function readPackingSlaClock(
  client: RpcClient,
  bucket: "wedding" | "ecommerce" | "b2b" | "adhoc",
  releasedAt: string,
  committedDueAt: string | null,
): Promise<{ data: PackingSlaClock | null; error: string | null }> {
  const result = await client.rpc("packing_sla_clock_v1", {
    p_bucket: bucket,
    p_released_at: releasedAt,
    p_committed_due_at: committedDueAt,
  });
  const rows = result.data as PackingSlaClock[] | null;
  return { data: rows?.[0] ?? null, error: errorText(result.error) };
}
