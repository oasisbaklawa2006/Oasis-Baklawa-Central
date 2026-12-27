import { supabase } from "@/integrations/supabase/client";
import { getFinanceOperationsClearanceFacts } from "@/lib/order-authority/financeClearanceAuthorityClient";

type RpcError = { message: string; code?: string };
type Query = PromiseLike<{ data: unknown; error: RpcError | null }> & {
  select(columns: string): Query;
  in(column: string, values: readonly unknown[]): Query;
  order(column: string, options: { ascending: boolean }): Query;
};
type CoreClient = {
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: RpcError | null }>;
  from(table: string): Query;
};

const db = supabase as unknown as CoreClient;

export type ProformaStatus = "READY_FOR_ISSUE" | "ISSUED";

export type OrderProforma = {
  id: string;
  commercialVersionId: string;
  status: ProformaStatus;
  number: string | null;
};

/** What Finance still has to do before an order may enter production. */
export type OrderFinanceStage =
  | { step: "no_price_record" }
  | { step: "create_proforma"; commercialVersionId: string }
  | { step: "issue_proforma"; proforma: OrderProforma }
  | { step: "record_advance"; proforma: OrderProforma; required: number; covered: number }
  | { step: "release"; proforma: OrderProforma; required: number; covered: number };

function rows(data: unknown): Record<string, unknown>[] {
  return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

const CHUNK = 100;

async function readAll(orderIds: readonly string[], read: (ids: readonly string[]) => Query): Promise<Record<string, unknown>[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < orderIds.length; i += CHUNK) chunks.push(orderIds.slice(i, i + CHUNK));
  const results = await Promise.all(chunks.map((ids) => read(ids)));
  return results.flatMap(({ data, error }) => {
    if (error) throw new Error(error.message);
    return rows(data);
  });
}

/** Reads the current stage of each order from Core; nothing is inferred from local state. */
export async function getOrderFinanceStages(orderIds: readonly string[]): Promise<Record<string, OrderFinanceStage>> {
  if (orderIds.length === 0) return {};
  const [versions, proformas] = await Promise.all([
    readAll(orderIds, (ids) => db.from("sales_order_commercial_versions").select("id, order_id, version_number")
      .in("order_id", ids).order("version_number", { ascending: false })),
    readAll(orderIds, (ids) => db.from("sales_order_proforma_invoices")
      .select("id, order_id, commercial_version_id, status, customer_visible_pi_number")
      .in("order_id", ids).in("status", ["READY_FOR_ISSUE", "ISSUED"])),
  ]);

  const entries = await Promise.all(orderIds.map(async (orderId): Promise<[string, OrderFinanceStage]> => {
    const commercialVersionId = text(versions.find((row) => row.order_id === orderId)?.id);
    if (!commercialVersionId) return [orderId, { step: "no_price_record" }];
    const current = proformas.find((row) => row.commercial_version_id === commercialVersionId);
    if (!current) return [orderId, { step: "create_proforma", commercialVersionId }];
    const proforma: OrderProforma = {
      id: String(current.id),
      commercialVersionId,
      status: current.status as ProformaStatus,
      number: text(current.customer_visible_pi_number),
    };
    if (proforma.status === "READY_FOR_ISSUE") return [orderId, { step: "issue_proforma", proforma }];
    const facts = await getFinanceOperationsClearanceFacts(orderId, proforma.id, commercialVersionId);
    return [orderId, {
      step: facts.eligibleForOperationsClearance ? "release" : "record_advance",
      proforma,
      required: facts.requiredAdvance,
      covered: facts.coveredAmount,
    }];
  }));
  return Object.fromEntries(entries);
}

async function call(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") throw new Error(`${fn} returned no result`);
  return row as Record<string, unknown>;
}

/** Creates the proforma for the order's current price record. Safe to repeat: the keys are derived from the record. */
export async function createProforma(orderId: string, commercialVersionId: string, actorId: string): Promise<string> {
  const key = `central:proforma:create:${orderId}:${commercialVersionId}`;
  const row = await call("create_sales_order_proforma_invoice_v1", {
    p_order_id: orderId,
    p_commercial_version_id: commercialVersionId,
    p_reason: "Proforma invoice for the confirmed order",
    p_source: "CENTRAL_FINANCE",
    p_correlation_id: key,
    p_idempotency_key: key,
    p_actor_id: actorId,
  });
  const id = text(row.pi_id);
  if (!id) throw new Error("Core did not return the proforma invoice");
  return id;
}

/** Gives the proforma its number and makes it visible to the customer. Needs an authenticator sign-in. */
export async function issueProforma(proformaId: string, actorId: string): Promise<string | null> {
  const key = `central:proforma:issue:${proformaId}`;
  const row = await call("issue_sales_order_proforma_invoice_v1", {
    p_pi_id: proformaId,
    p_reason: "Proforma invoice issued to the customer",
    p_source: "CENTRAL_FINANCE",
    p_correlation_id: key,
    p_idempotency_key: key,
    p_actor_id: actorId,
  });
  return text(row.customer_visible_pi_number);
}
