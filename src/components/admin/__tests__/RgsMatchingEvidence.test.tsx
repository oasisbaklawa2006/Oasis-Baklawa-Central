import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import { RgsMatchingEvidence } from "../RgsMatchingEvidence";

const ORDER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const RES = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const client = (result: { data?: unknown; error?: { code?: string; message?: string } | null }) =>
  ({ rpc: vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null }) }) as unknown as CoreRpcClient & { rpc: ReturnType<typeof vi.fn> };

describe("RgsMatchingEvidence (Core #680, read-only)", () => {
  it("reads rgs_pull_order_matching_v1 for the selected order and renders Core's figures", async () => {
    const c = client({ data: [{ reservation_id: RES, sku: "SKU-1", available: 12, allocated: 4, short: 3, received: null }] });
    render(<RgsMatchingEvidence orderId={ORDER} client={c} />);
    await screen.findByText("SKU-1");
    expect(c.rpc).toHaveBeenCalledWith("rgs_pull_order_matching_v1", { p_order_id: ORDER });
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument(); // unevidenced "received" is not shown as zero
  });

  it("says so when Core returns no evidence instead of showing zeros", async () => {
    render(<RgsMatchingEvidence orderId={ORDER} client={client({ data: [] })} />);
    expect(await screen.findByTestId("rgs-matching-empty")).toBeInTheDocument();
  });

  it("re-reads Core when the parent's reloadKey changes, so a failed match can be retried", async () => {
    const c = client({ error: { code: "XX000", message: "boom" } });
    const { rerender } = render(<RgsMatchingEvidence orderId={ORDER} reloadKey={1} client={c} />);
    await screen.findByTestId("rgs-matching-unavailable");
    c.rpc.mockResolvedValue({ data: [{ reservation_id: RES, sku: "SKU-2", available: 5, allocated: 5, short: 0, received: 5 }], error: null });
    rerender(<RgsMatchingEvidence orderId={ORDER} reloadKey={2} client={c} />);
    await screen.findByText("SKU-2");
    expect(c.rpc).toHaveBeenCalledTimes(2);
  });

  it("says the contract is not deployed when the RPC is missing", async () => {
    render(<RgsMatchingEvidence orderId={ORDER} client={client({ error: { code: "PGRST202", message: "Could not find the function" } })} />);
    await waitFor(() => expect(screen.getByTestId("rgs-matching-unavailable")).toHaveTextContent(/not deployed/));
  });
});
