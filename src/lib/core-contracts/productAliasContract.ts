import { callCoreRpc, errorHas, isRpcUnavailable, isUuid, type CoreRpcClient } from "./coreRpc";

/** Core PR #679: upsert_product_alias_governed(p_product_id uuid, p_alias text) -> product_aliases row. */
export type AliasWriteFailure = "auth" | "forbidden" | "invalid" | "not_found" | "collision" | "unavailable" | "unknown";

export interface ProductAliasRow {
  id: string;
  aliasText: string;
  canonicalName: string | null;
  productId: string | null;
}

export type AliasWriteResult = { ok: true; row: ProductAliasRow } | { ok: false; failure: AliasWriteFailure };

/** Mirrors Core's normalisation (btrim, collapse whitespace, lower) for a client-side duplicate hint only. */
export function normalizeAliasKey(alias: string): string {
  return alias.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Core's own length bound; the server remains authoritative. */
export const ALIAS_MAX_LENGTH = 160;

function toRow(data: unknown): ProductAliasRow | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.alias_text !== "string") return null;
  return {
    id: r.id,
    aliasText: r.alias_text,
    canonicalName: typeof r.canonical_name === "string" ? r.canonical_name : null,
    productId: typeof r.product_id === "string" ? r.product_id : null,
  };
}

export async function upsertProductAliasGoverned(client: CoreRpcClient, productId: string, alias: string): Promise<AliasWriteResult> {
  if (!isUuid(productId)) return { ok: false, failure: "invalid" };
  const clean = alias.replace(/\s+/g, " ").trim();
  if (clean.length < 1 || clean.length > ALIAS_MAX_LENGTH) return { ok: false, failure: "invalid" };

  const { data, error } = await callCoreRpc(client, "upsert_product_alias_governed", { p_product_id: productId, p_alias: clean });
  if (error) {
    if (isRpcUnavailable(error)) return { ok: false, failure: "unavailable" };
    if (errorHas(error, "AUTH_REQUIRED", "28000")) return { ok: false, failure: "auth" };
    if (errorHas(error, "ALIAS_WRITE_FORBIDDEN", "42501")) return { ok: false, failure: "forbidden" };
    if (errorHas(error, "PRODUCT_ALIAS_COLLISION", "23505")) return { ok: false, failure: "collision" };
    if (errorHas(error, "INVALID_PRODUCT_ALIAS", "22023")) return { ok: false, failure: "invalid" };
    if (errorHas(error, "PRODUCT_NOT_FOUND", "P0002")) return { ok: false, failure: "not_found" };
    return { ok: false, failure: "unknown" };
  }
  const row = toRow(data);
  // A success without a row is not evidence of a write: do not claim one.
  return row ? { ok: true, row } : { ok: false, failure: "unknown" };
}

export function describeAliasFailure(failure: AliasWriteFailure, alias: string): string {
  switch (failure) {
    case "forbidden":
      return "Only Admin or Super Admin can change product aliases. Ask an administrator to add this alias.";
    case "collision":
      return `"${alias}" is already used by another product (aliases match regardless of capitalisation and extra spaces). Pick a different alias.`;
    case "invalid":
      return "Enter an alias between 1 and 160 characters.";
    case "not_found":
      return "That product no longer exists. Reload and pick the product again.";
    case "auth":
      return "Your session has expired. Sign in again to save aliases.";
    case "unavailable":
      return "Alias saving is not available yet (the governed Core contract is not deployed here). Nothing was saved.";
    case "unknown":
      return "The alias save could not be confirmed. Refresh and check the alias list before retrying.";
  }
}
