import { beforeEach, describe, expect, it, vi } from "vitest";

const { fromMock, rpcMock } = vi.hoisted(() => ({ fromMock: vi.fn(), rpcMock: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: fromMock, rpc: rpcMock } }));

import { confirmSalesOrderDraftDetails, markPotentialOrderConverted } from "../draftApprovalConfirmation";
import type { SalesOrderDraftBundle } from "../types";

function bundle(over: Record<string, unknown> = {}): SalesOrderDraftBundle {
  return {
    draft: { id: "draft-1", company_id: "company-1", potential_order_id: "po-1", promoted_order_id: null, ...over },
    lines: [{ product_id: "p-1", raw_quantity: 3, normalized_quantity: 3, operator_quantity: 5, raw_unit: "kg", normalized_unit: "kg" }],
    auditLog: [],
  } as unknown as SalesOrderDraftBundle;
}

function sourceMessage(data: unknown, error: { message: string } | null = null) {
  fromMock.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data, error }) }) }) });
}

beforeEach(() => {
  fromMock.mockReset();
  rpcMock.mockReset().mockResolvedValue({ error: null });
});

describe("confirmSalesOrderDraftDetails", () => {
  it("records the five details as confirmed by a person, with the quantity staff set", async () => {
    sourceMessage({ source_message_id: "m-1" });
    await confirmSalesOrderDraftDetails(bundle());
    expect(rpcMock.mock.calls.map(([, args]) => args.p_field_key)).toEqual([
      "client_identity", "product", "quantity", "unit_packaging", "moq_carton",
    ]);
    for (const [name, args] of rpcMock.mock.calls) {
      expect(name).toBe("record_whatsapp_order_field_evidence");
      expect(args).toMatchObject({ p_source_message_id: "m-1", p_extraction_state: "operator_confirmation" });
      expect(args.p_evidence_key).toBe(`draft-approval:draft-1:${args.p_field_key}`);
    }
    expect(rpcMock.mock.calls[2][1].p_candidate_value).toEqual({ lines: [{ product_id: "p-1", quantity: 5, unit: "kg" }] });
  });

  it("stops at the first refusal", async () => {
    sourceMessage({ source_message_id: "m-1" });
    rpcMock.mockResolvedValue({ error: { message: "WA3_TRIAGE_REQUIRED" } });
    await expect(confirmSalesOrderDraftDetails(bundle())).rejects.toThrow("WA3_TRIAGE_REQUIRED");
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });

  it("refuses when the message behind the draft is missing", async () => {
    sourceMessage(null);
    await expect(confirmSalesOrderDraftDetails(bundle())).rejects.toThrow("could not be found");
    expect(rpcMock).not.toHaveBeenCalled();
  });
});

describe("markPotentialOrderConverted", () => {
  it("closes the request against the order that was made", async () => {
    expect(await markPotentialOrderConverted(bundle({ promoted_order_id: "order-1" }), "admin-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("transition_whatsapp_potential_order", expect.objectContaining({
      p_potential_order_id: "po-1", p_to_state: "CONVERTED", p_sales_order_draft_id: "draft-1", p_sales_order_id: "order-1",
    }));
  });

  it("reports a failure without throwing, because the order already exists", async () => {
    rpcMock.mockResolvedValue({ error: { message: "OWNER_REQUIRED" } });
    expect(await markPotentialOrderConverted(bundle({ promoted_order_id: "order-1" }), "admin-1")).toBe(false);
  });
});
