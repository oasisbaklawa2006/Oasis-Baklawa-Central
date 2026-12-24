import { supabase } from "@/integrations/supabase/client";

/**
 * Stock, factory-task, return and audit-archive saves. Core writes every table involved, including the audit
 * entry, in one transaction, so Central must not write any of them itself. Repeating a call with
 * the same values is safe: Core applies it once.
 */
type RpcError = { code?: string; message: string };
type AtomicRpcClient = {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError | null }>;
};

/** The save may or may not have been applied, for example because the response was lost. */
export class UnconfirmedSaveError extends Error {
  constructor() {
    super("The save could not be confirmed.");
    this.name = "UnconfirmedSaveError";
  }
}

const FRIENDLY_ERRORS: Record<string, string> = {
  STOCK_ADJUST_STAFF_REQUIRED: "Only active internal staff can adjust stock.",
  STOCK_ADJUST_TYPE_NOT_ALLOWED: "This type of adjustment cannot be recorded here.",
  STOCK_ADJUST_QUANTITY_INVALID: "Enter a quantity above zero.",
  STOCK_ADJUST_IDEMPOTENCY_CONFLICT: "This change was already sent with different values.",
  STOCK_ROWS_DUPLICATED_FOR_PRODUCT: "This product has more than one stock record. The duplicate must be corrected first.",
  PRODUCT_NOT_FOUND: "This product no longer exists.",
  INTERNAL_TASK_ROLE_REQUIRED: "Your role cannot send factory tasks. Ask an admin, operations or production manager, or a store lead.",
  INTERNAL_TASK_DEPARTMENT_INVALID: "This department has no production line, so no TV would show the task.",
  INTERNAL_TASK_QUANTITY_INVALID: "Enter a quantity above zero.",
  INTERNAL_TASK_TYPE_INVALID: "Select a valid task type.",
  INTERNAL_TASK_IDEMPOTENCY_CONFLICT: "This task was already sent with different values.",
  CREDIT_ACTOR_REQUIRED: "Only active internal staff can settle returns.",
  CREDIT_FINANCE_AUTHORITY_REQUIRED: "Only Finance or an admin can settle returns.",
  CREDIT_AAL2_REQUIRED: "Complete two-step sign-in before settling a return.",
  RETURN_CREDIT_AMOUNT_INVALID: "Enter a valid amount with at most two decimals.",
  RETURN_NOT_FOUND: "This return no longer exists.",
  RETURN_ALREADY_CREDITED_DIFFERENT_AMOUNT: "This return was already credited with a different amount.",
  RETURN_ALREADY_SETTLED_DIFFERENTLY: "This return was already settled with different details.",
  RETURN_ORDER_COMPANY_REQUIRED: "This return is not linked to a company, so there is no wallet to credit.",
  RETURN_SINGLE_ACTIVE_PI_REQUIRED: "The order needs exactly one active proforma invoice before its return can be credited.",
  RETURN_FAULT_INVALID: "Select a valid fault type.",
  RETURN_FAULT_DEPARTMENT_REQUIRED: "Select the faulty department for manufacturing defects.",
  RETURN_NOT_AT_GATE: "This return is no longer waiting at the gate.",
  WALLET_SOURCE_DUPLICATE_CONFLICT:
    "The wallet was already credited for this return, with a different amount, invoice or person. No second credit was made.",
  AUDIT_ARCHIVE_ADMIN_REQUIRED: "Only an active admin can archive audit logs.",
};

/** PostgREST reports an RPC that the backend release does not have yet as PGRST202. */
const RPC_NOT_FOUND = "PGRST202";

/** Only an answer from the database or API proves a rollback. PGRST0xx and 08xxx are lost connections. */
function provesRollback(code: string | undefined): boolean {
  return !!code && /^(PGRST[1-9]\d{2}|[0-9A-Z]{5})$/.test(code) && !code.startsWith("08");
}

async function callAtomicSave(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await (supabase as unknown as AtomicRpcClient).rpc(name, args);
  if (error?.code === RPC_NOT_FOUND) {
    throw new Error("This action is not available until the Core release for it is live. Nothing was changed.");
  }
  if (error) {
    if (!provesRollback(error.code)) throw new UnconfirmedSaveError();
    throw new Error(FRIENDLY_ERRORS[error.message] ?? error.message);
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new UnconfirmedSaveError();
  return data as Record<string, unknown>;
}

export type StockAdjustment = {
  productId: string;
  adjustmentType: string;
  quantity: number;
  /** One key per intended change. Reuse it to retry; a new key adds the quantity again. */
  idempotencyKey: string;
  notes?: string;
};

/** Adds stock and returns the quantity right after this change. */
export async function adjustFactoryStock(change: StockAdjustment): Promise<number> {
  const result = await callAtomicSave("adjust_factory_stock_v1", {
    p_product_id: change.productId,
    p_adjustment_type: change.adjustmentType,
    p_quantity: change.quantity,
    p_idempotency_key: change.idempotencyKey,
    p_notes: change.notes || null,
  });
  const quantity = result.new_quantity == null ? NaN : Number(result.new_quantity);
  if (result.product_id !== change.productId || !Number.isFinite(quantity)) throw new UnconfirmedSaveError();
  return quantity;
}

export type FactoryTask = {
  productId: string;
  /** Core production department code, as used by the factory TVs. */
  department: string;
  quantity: number;
  taskType: string;
  /** One key per intended task. Reuse it to retry; a new key creates another task. */
  idempotencyKey: string;
};

/** Puts an internal task on a department's production queue, which its TV shows. */
export async function createFactoryTask(task: FactoryTask): Promise<void> {
  const result = await callAtomicSave("create_internal_production_task_v1", {
    p_product_id: task.productId,
    p_department: task.department,
    p_quantity: task.quantity,
    p_task_type: task.taskType,
    p_idempotency_key: task.idempotencyKey,
  });
  if (typeof result.job_id !== "string") throw new UnconfirmedSaveError();
}

/** Credits the wallet and closes the order return. */
export async function settleOrderReturn(returnId: string, creditAmount: number): Promise<void> {
  const result = await callAtomicSave("settle_order_return_v1", {
    p_return_id: returnId,
    p_credit_amount: creditAmount,
  });
  if (result.return_id !== returnId || result.status !== "credited" || Number(result.credit_amount) !== creditAmount) {
    throw new UnconfirmedSaveError();
  }
}

/** Credits the wallet, if the value is above zero, and settles the inward return. */
export async function settleInwardAdvice(settlement: {
  adviceId: string;
  settlementValue: number;
  fault: string;
  department: string | null;
}): Promise<void> {
  const result = await callAtomicSave("settle_inward_advice_v1", {
    p_advice_id: settlement.adviceId,
    p_settlement_value: settlement.settlementValue,
    p_fault_attribution: settlement.fault,
    p_fault_department: settlement.department,
  });
  if (
    result.advice_id !== settlement.adviceId ||
    result.status !== "settled" ||
    Number(result.settlement_value) !== settlement.settlementValue
  ) {
    throw new UnconfirmedSaveError();
  }
}

/** Archives one batch of audit logs older than 90 days. `remaining` counts the old logs still live. */
export async function archiveAuditLogBatch(): Promise<{ archived: number; remaining: number }> {
  const { archived, remaining } = await callAtomicSave("archive_audit_logs_v1", {});
  if (typeof archived !== "number" || typeof remaining !== "number") throw new UnconfirmedSaveError();
  return { archived, remaining };
}
