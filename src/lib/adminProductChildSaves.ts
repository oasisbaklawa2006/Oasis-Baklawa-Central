import { supabase } from "@/integrations/supabase/client";
import { MutationNotPersistedError, assertMutationPersisted, assertReturnedIdsMatch } from "@/lib/supabaseMutationGuard";

/**
 * Recipe (product_bom) and tag (product_tag_mapping) saves for the Central product page.
 * Only differences from the loaded rows are written, and removals always come last, so a
 * failed save can never leave a product with less than it started with.
 */

export interface BomComponent {
  id: string;
  component_product_id: string | null;
  component_name: string;
  quantity_per_unit: number;
  uom: string;
  source_department: string;
  unit_cost?: number;
  bom_type?: string;
}

type EditableBomColumns = {
  component_product_id: string | null;
  component_name: string | null;
  quantity_per_unit: number;
  source_department: string | null;
};

export interface BomPlan {
  updates: Array<{ id: string; changes: Partial<EditableBomColumns> }>;
  additions: Array<EditableBomColumns & { id: string; product_id: string; bom_type?: string }>;
  removals: string[];
}

export interface LinkedVariant {
  id: string;
  variant_name: string;
  sku: string;
}

export interface TagMapping {
  id: string;
  tag_id: string | null;
}

/** Some of the rows were written before the failure, so "not saved" would be untrue. */
export class PartialSaveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PartialSaveError";
  }
}

export function describeSaveError(err: unknown): string {
  if (err instanceof MutationNotPersistedError) {
    return (
      err.causeError?.message ??
      "the database changed nothing. The record may have been removed, or your login may not be allowed to change it"
    );
  }
  const { message, details } = (err ?? {}) as { message?: string; details?: string };
  return message || details || "unknown error";
}

export async function loadBomComponents(productId: string): Promise<BomComponent[]> {
  const { data, error } = await supabase
    .from("product_bom")
    .select("*")
    .eq("product_id", productId)
    .order("created_at");
  if (error) throw new Error(`Recipe could not be loaded: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id,
    component_product_id: row.component_product_id,
    component_name: row.component_name || "",
    quantity_per_unit: row.quantity_per_unit || 1,
    uom: row.source_department ? "Gms" : "Pcs",
    source_department: row.source_department || "",
    unit_cost: 0,
    bom_type: row.bom_type,
  }));
}

export async function loadLinkedVariants(
  productId: string,
): Promise<{ variants: LinkedVariant[]; baseSku: string | null }> {
  const { data, error } = await supabase
    .from("product_variants")
    .select("id, product_id, basis_product_id, basis_sku, variant_key, sku")
    .or(`product_id.eq.${productId},basis_product_id.eq.${productId}`)
    .order("created_at");
  if (error) throw new Error(`Variants could not be loaded: ${error.message}`);
  const rows = data ?? [];
  return {
    variants: rows
      .filter((row) => row.basis_product_id === productId)
      .map((row) => ({ id: row.id, variant_name: row.variant_key, sku: row.sku })),
    baseSku: rows.find((row) => row.product_id === productId)?.basis_sku ?? null,
  };
}

const editableColumns = (component: BomComponent): EditableBomColumns => ({
  component_product_id: component.component_product_id || null,
  component_name: component.component_name.trim() ? component.component_name : null,
  quantity_per_unit: component.quantity_per_unit,
  source_department: component.source_department || null,
});

export function planBomChanges(productId: string, loaded: BomComponent[], edited: BomComponent[]): BomPlan {
  const loadedById = new Map(loaded.map((component) => [component.id, component]));
  const editedIds = new Set(edited.map((component) => component.id));
  const loadedTypes = new Set(loaded.map((component) => component.bom_type));
  const sharedType = loadedTypes.size === 1 ? loaded[0].bom_type : undefined;
  const plan: BomPlan = {
    updates: [],
    additions: [],
    removals: loaded.filter((component) => !editedIds.has(component.id)).map((component) => component.id),
  };

  for (const component of edited) {
    const next = editableColumns(component);
    const original = loadedById.get(component.id);
    if (!original) {
      plan.additions.push({
        id: component.id,
        product_id: productId,
        ...next,
        ...(sharedType ? { bom_type: sharedType } : {}),
      });
      continue;
    }
    const before = editableColumns(original);
    const changes = Object.fromEntries(
      Object.entries(next).filter(([column, value]) => before[column as keyof EditableBomColumns] !== value),
    ) as Partial<EditableBomColumns>;
    if (Object.keys(changes).length > 0) plan.updates.push({ id: component.id, changes });
  }
  return plan;
}

export const hasBomChanges = (plan: BomPlan): boolean =>
  plan.updates.length + plan.additions.length + plan.removals.length > 0;

/** True when the plan would write a component with no name. */
export const hasUnnamedComponent = (plan: BomPlan): boolean =>
  plan.additions.some((row) => row.component_name === null) ||
  plan.updates.some((row) => row.changes.component_name === null);

/**
 * Deletes by id. A policy-blocked delete returns no error and no rows, and so does one that already
 * happened (a retry), so a short result is settled by checking whether the rows are still there.
 */
async function removeRows(table: "product_bom" | "product_tag_mapping", ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const removed = await supabase.from(table).delete().in("id", ids).select("id");
  if (removed.error) throw new MutationNotPersistedError(removed.error.message, removed.error);
  if ((removed.data ?? []).length === ids.length) return;
  const remaining = await supabase.from(table).select("id").in("id", ids);
  if (remaining.error) throw new MutationNotPersistedError(remaining.error.message, remaining.error);
  if ((remaining.data ?? []).length > 0) {
    throw new MutationNotPersistedError(`${remaining.data.length} row(s) in ${table} were not deleted`);
  }
}

export async function saveBomChanges(plan: BomPlan): Promise<void> {
  let wrote = false;
  try {
    for (const { id, changes } of plan.updates) {
      const result = await supabase.from("product_bom").update(changes).eq("id", id).select("id");
      assertMutationPersisted("update", result);
      wrote = true;
    }
    if (plan.additions.length > 0) {
      const result = await supabase.from("product_bom").upsert(plan.additions, { onConflict: "id" }).select("id");
      assertMutationPersisted("insert", result);
      wrote = true;
      assertReturnedIdsMatch(result, plan.additions.map((row) => row.id));
    }
    await removeRows("product_bom", plan.removals);
  } catch (err) {
    throw wrote ? new PartialSaveError(describeSaveError(err)) : err;
  }
}

export async function loadTagMappings(productId: string): Promise<TagMapping[]> {
  const { data, error } = await supabase
    .from("product_tag_mapping")
    .select("id, tag_id")
    .eq("product_id", productId);
  if (error) throw error;
  return data ?? [];
}

export async function saveTagChanges(
  productId: string,
  loaded: TagMapping[],
  selectedTagIds: string[],
): Promise<void> {
  const loadedTagIds = new Set(loaded.map((mapping) => mapping.tag_id));
  const additions = selectedTagIds
    .filter((tagId) => !loadedTagIds.has(tagId))
    .map((tag_id) => ({ product_id: productId, tag_id }));
  const removals = loaded
    .filter((mapping) => mapping.tag_id && !selectedTagIds.includes(mapping.tag_id))
    .map((mapping) => mapping.id);

  if (additions.length > 0) {
    // Upsert so that a retry after a partial failure does not hit the unique (product_id, tag_id) rule.
    const result = await supabase
      .from("product_tag_mapping")
      .upsert(additions, { onConflict: "product_id,tag_id" })
      .select("id");
    assertMutationPersisted("insert", result);
    if ((result.data ?? []).length !== additions.length) {
      throw new PartialSaveError(`only ${result.data?.length} of ${additions.length} new tags were added`);
    }
  }
  try {
    await removeRows("product_tag_mapping", removals);
  } catch (err) {
    throw additions.length > 0 ? new PartialSaveError(describeSaveError(err)) : err;
  }
}
