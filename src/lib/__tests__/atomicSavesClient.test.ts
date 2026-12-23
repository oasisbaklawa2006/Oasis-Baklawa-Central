import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  adjustFactoryStock,
  archiveAuditLogBatch,
  settleInwardAdvice,
  settleOrderReturn,
  UnconfirmedSaveError,
} from "../atomicSavesClient";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

const stock = { productId: "p1", adjustmentType: "manual_correction", quantity: 5, idempotencyKey: "k1" };
const inward = { adviceId: "a1", settlementValue: 80, fault: "Sales Error", department: null };
const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => error as Error);

beforeEach(() => rpc.mockReset());

describe("atomicSavesClient", () => {
  it("sends each save as one Core call with the parameter names Core declares", async () => {
    rpc.mockResolvedValueOnce({ data: { product_id: "p1", new_quantity: 17 }, error: null });
    await expect(adjustFactoryStock(stock)).resolves.toBe(17);
    expect(rpc).toHaveBeenLastCalledWith("adjust_factory_stock_v1", {
      p_product_id: "p1", p_adjustment_type: "manual_correction", p_quantity: 5, p_idempotency_key: "k1", p_notes: null,
    });

    rpc.mockResolvedValueOnce({ data: { return_id: "r1", status: "credited", credit_amount: 150 }, error: null });
    await settleOrderReturn("r1", 150);
    expect(rpc).toHaveBeenLastCalledWith("settle_order_return_v1", { p_return_id: "r1", p_credit_amount: 150 });

    rpc.mockResolvedValueOnce({ data: { advice_id: "a1", status: "settled", settlement_value: 80 }, error: null });
    await settleInwardAdvice(inward);
    expect(rpc).toHaveBeenLastCalledWith("settle_inward_advice_v1", {
      p_advice_id: "a1", p_settlement_value: 80, p_fault_attribution: "Sales Error", p_fault_department: null,
    });

    rpc.mockResolvedValueOnce({ data: { archived: 3, remaining: 2 }, error: null });
    await expect(archiveAuditLogBatch()).resolves.toEqual({ archived: 3, remaining: 2 });
    expect(rpc).toHaveBeenLastCalledWith("archive_audit_logs_v1", {});
  });

  it("says nothing was changed when Core does not have the function yet", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "not found" } });
    const error = await failure(adjustFactoryStock(stock));
    expect(error?.message).toMatch(/not available until the Core release.*Nothing was changed/);
    expect(error).not.toBeInstanceOf(UnconfirmedSaveError);
  });

  it("explains a rejection from Core in plain words", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "CREDIT_AAL2_REQUIRED" } });
    const error = await failure(settleOrderReturn("r1", 150));
    expect(error?.message).toMatch(/two-step sign-in/);
    expect(error).not.toBeInstanceOf(UnconfirmedSaveError);
  });

  it.each([
    ["the response is lost", { data: null, error: { code: "", message: "TypeError: Failed to fetch" } }],
    ["the gateway times out", { data: null, error: { message: "upstream request timeout" } }],
    ["the database connection drops", { data: null, error: { code: "PGRST001", message: "connection lost" } }],
    ["Core confirms nothing", { data: null, error: null }],
    ["Core confirms another record", { data: { product_id: "p2", new_quantity: 17 }, error: null }],
  ])("reports an unknown outcome when %s", async (_name, response) => {
    rpc.mockResolvedValue(response);
    expect(await failure(adjustFactoryStock(stock))).toBeInstanceOf(UnconfirmedSaveError);
  });

  it("does not accept a settlement confirmed for a different amount", async () => {
    rpc.mockResolvedValueOnce({ data: { return_id: "r1", status: "credited", credit_amount: 15 }, error: null });
    expect(await failure(settleOrderReturn("r1", 150))).toBeInstanceOf(UnconfirmedSaveError);
    rpc.mockResolvedValueOnce({ data: { advice_id: "a1", status: "settled", settlement_value: 8 }, error: null });
    expect(await failure(settleInwardAdvice(inward))).toBeInstanceOf(UnconfirmedSaveError);
  });
});
