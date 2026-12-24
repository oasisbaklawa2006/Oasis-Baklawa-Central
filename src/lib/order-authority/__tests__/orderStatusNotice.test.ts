import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpcMock, invokeMock } = vi.hoisted(() => ({ rpcMock: vi.fn(), invokeMock: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: rpcMock,
    functions: { invoke: invokeMock },
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: "actor-1" } }, error: null })) },
  },
}));
vi.mock("@/lib/order-authority/paymentAuthorityClient", () => ({
  resolvePaymentBinding: vi.fn(async () => ({ piId: "pi-1", commercialVersionId: "v-1" })),
}));
vi.mock("@/lib/order-authority/financeClearanceAuthorityClient", () => ({
  getFinanceOperationsClearanceFacts: vi.fn(async () => ({ latestClearanceDecision: "GRANTED" })),
}));

import {
  releaseOrderToDispatched,
  releaseOrderToInProduction,
  releaseOrderToManufacturing,
  releaseOrderToPackedReady,
} from "../orderAuthorityClient";

const accepted = { data: { ok: true, order_id: "o1" }, error: null };

describe("order status notices", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    rpcMock.mockReset().mockResolvedValue(accepted);
    invokeMock.mockReset().mockResolvedValue({ data: { success: true }, error: null });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
  });

  it.each([
    ["order_confirmed", releaseOrderToManufacturing],
    ["order_confirmed", releaseOrderToInProduction],
    ["order_dispatched", releaseOrderToDispatched],
  ])("asks Core for %s with only the order and the notice", async (notice, release) => {
    await release("o1");
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock.mock.calls[0]).toEqual([
      "notify-event",
      { body: { event: "order_status_notice", orderId: "o1", notice }, timeout: 20_000 },
    ]);
  });

  it("asks for nothing when the step is denied, replayed or has no notice", async () => {
    rpcMock.mockResolvedValue({ data: { ok: false, blockers: [{ message: "Blocked" }] }, error: null });
    await expect(releaseOrderToDispatched("o1")).rejects.toThrow("Blocked");
    rpcMock.mockResolvedValue({ data: { ok: true, already_applied: true }, error: null });
    await releaseOrderToDispatched("o1");
    rpcMock.mockResolvedValue(accepted);
    await releaseOrderToPackedReady("o1");
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("never fails or delays the order step", async () => {
    invokeMock.mockRejectedValueOnce(new Error("offline"));
    await expect(releaseOrderToDispatched("o1")).resolves.toMatchObject({ ok: true });
    invokeMock.mockImplementationOnce(() => { throw new Error("no client"); });
    await expect(releaseOrderToDispatched("o1")).resolves.toMatchObject({ ok: true });
    invokeMock.mockReturnValueOnce(new Promise(() => {}));
    await expect(releaseOrderToDispatched("o1")).resolves.toMatchObject({ ok: true });
  });
});
