import { supabase } from "@/integrations/supabase/client";

/**
 * Typed boundary for oasis-supabase-core RPCs that are not yet in the generated Supabase types (Core PRs #679/#680).
 * Central consumes these contracts; it never defines them. A missing function surfaces as "unavailable" (fail closed),
 * never as an invented result.
 */
export interface CoreRpcError {
  code?: string | null;
  message?: string | null;
}

export interface CoreRpcResult {
  data: unknown;
  error: CoreRpcError | null;
}

export interface CoreRpcClient {
  rpc: (name: string, args?: Record<string, unknown>) => PromiseLike<CoreRpcResult>;
}

export function defaultCoreRpcClient(): CoreRpcClient {
  return supabase as unknown as CoreRpcClient;
}

/** Runs one RPC; a thrown transport failure becomes an error result so callers handle a single shape. */
export async function callCoreRpc(client: CoreRpcClient, name: string, args?: Record<string, unknown>): Promise<CoreRpcResult> {
  try {
    return await client.rpc(name, args);
  } catch (error) {
    return { data: null, error: { code: null, message: error instanceof Error ? error.message : "transport_failure" } };
  }
}

/** True when the function is not deployed (PostgREST PGRST202 / Postgres 42883 / schema-cache miss). */
export function isRpcUnavailable(error: CoreRpcError | null | undefined): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();
  return (
    code === "PGRST202" ||
    code === "42883" ||
    message.includes("could not find the function") ||
    (message.includes("function") && message.includes("does not exist")) ||
    message.includes("schema cache")
  );
}

/** Core raises named exceptions (e.g. PRODUCT_ALIAS_COLLISION); the SQLSTATE is the secondary signal. */
export function errorHas(error: CoreRpcError | null | undefined, name: string, sqlstate?: string): boolean {
  if (!error) return false;
  if ((error.message ?? "").includes(name)) return true;
  return sqlstate !== undefined && error.code === sqlstate;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}
