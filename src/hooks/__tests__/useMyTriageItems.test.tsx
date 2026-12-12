import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { useMyTriageItems } from "../useMyTriageItems";
import type { CoreRpcClient } from "@/lib/core-contracts/coreRpc";

const OWNER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const row = (owner: string, n: number) => ({ item_id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, source_key: `src.${n}`, owner_id: owner, hard_stop: false });

describe("useMyTriageItems owner binding", () => {
  it("never returns the previous owner's items on the render where the owner changes in place", async () => {
    const rpc = vi.fn().mockImplementation(async () => ({ data: [row(OWNER_A, 1)], error: null }));
    const client = { rpc } as unknown as CoreRpcClient;
    const seen: Array<{ owner: string; items: string[]; status: string }> = [];
    const { result, rerender } = renderHook(({ owner }) => {
      const value = useMyTriageItems(owner, client);
      seen.push({ owner, items: value.items.map(i => i.ownerId), status: value.status });
      return value;
    }, { initialProps: { owner: OWNER_A } });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.items).toHaveLength(1);

    rpc.mockImplementation(async () => ({ data: [row(OWNER_B, 2)], error: null }));
    rerender({ owner: OWNER_B });
    // Every render committed for owner B must never expose an item owned by A.
    for (const entry of seen.filter(s => s.owner === OWNER_B)) expect(entry.items.every(o => o === OWNER_B)).toBe(true);
    expect(seen.filter(s => s.owner === OWNER_B)[0]).toMatchObject({ items: [], status: "loading" });
    await waitFor(() => expect(result.current.items.map(i => i.ownerId)).toEqual([OWNER_B]));
  });
});
