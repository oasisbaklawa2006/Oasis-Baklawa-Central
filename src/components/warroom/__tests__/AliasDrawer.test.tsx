import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const PRODUCT = "88888888-8888-4888-8888-888888888888";
const calls = { from: [] as string[], mutations: [] as string[], rpc: [] as Array<[string, unknown]> };
let rpcResult: { data: unknown; error: { code?: string; message?: string } | null } = { data: null, error: null };
let aliasReadError: unknown = null;
let aliasReadGate: Promise<void> | null = null;

function builder(table: string) {
  // Explicit methods (no computed property writes): the mock records any mutation attempt.
  const mutate = (name: string) => () => {
    calls.mutations.push(`${table}.${name}`);
    return b;
  };
  const chain = () => b;
  const b = {
    select: chain,
    eq: chain,
    order: chain,
    ilike: chain,
    update: mutate("update"),
    insert: mutate("insert"),
    delete: mutate("delete"),
    upsert: mutate("upsert"),
    maybeSingle: async () => ({ data: { id: PRODUCT, name: "Pistachio Roll", aliases: ["legacy roll"] }, error: null }),
    then: (resolve: (v: unknown) => unknown) => {
      const data =
        table === "products"
          ? [{ id: PRODUCT, name: "Pistachio Roll", aliases: ["legacy roll"] }]
          : table === "product_aliases"
            ? [{ alias_text: "governed roll" }]
            : [];
      return (table === "product_aliases" && aliasReadGate ? aliasReadGate : Promise.resolve())
        .then(() => ({ data, error: table === "product_aliases" ? aliasReadError : null })).then(resolve);
    },
  };
  return b;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => { calls.from.push(table); return builder(table); },
    rpc: async (name: string, args: unknown) => { calls.rpc.push([name, args]); return rpcResult; },
    functions: { invoke: vi.fn() },
  },
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import AliasDrawer from "../AliasDrawer";

function submitAlias(value: string) {
  const input = screen.getByPlaceholderText("e.g. kitta, mix tart");
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: "Enter" });
}

async function openAndSelect() {
  render(<AliasDrawer open onOpenChange={() => undefined} />);
  fireEvent.click(await screen.findByText("Pistachio Roll"));
  await screen.findByText("governed roll");
}

describe("AliasDrawer (Core #679 governed alias write)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calls.from.length = 0; calls.mutations.length = 0; calls.rpc.length = 0;
    rpcResult = { data: { id: "99999999-9999-4999-8999-999999999999", alias_text: "Pista", canonical_name: "Pistachio Roll", product_id: PRODUCT }, error: null };
    aliasReadError = null;
    aliasReadGate = null;
  });

  it("shows legacy and governed aliases together and offers no removal", async () => {
    await openAndSelect();
    expect(screen.getByText("legacy roll")).toBeInTheDocument();
    expect(screen.getByText("governed roll")).toBeInTheDocument();
    expect(screen.getByTestId("alias-removal-unavailable")).toBeInTheDocument();
  });

  it("saves through upsert_product_alias_governed and performs no direct table mutation", async () => {
    await openAndSelect();
    submitAlias("  Pista ");
    await waitFor(() => expect(calls.rpc).toContainEqual(["upsert_product_alias_governed", { p_product_id: PRODUCT, p_alias: "Pista" }]));
    expect(calls.mutations).toEqual([]);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("tells the operator when their role is denied, and saves nothing", async () => {
    rpcResult = { data: null, error: { code: "42501", message: "ALIAS_WRITE_FORBIDDEN" } };
    await openAndSelect();
    submitAlias("Pista");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Admin or Super Admin/)));
    expect(calls.mutations).toEqual([]);
  });

  it("tells the operator about a normalised collision", async () => {
    rpcResult = { data: null, error: { code: "23505", message: "PRODUCT_ALIAS_COLLISION" } };
    await openAndSelect();
    submitAlias("PISTA  roll");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/already used by another product/)));
  });

  it("shows a retryable failure, not the legacy list, when the governed alias read fails", async () => {
    aliasReadError = { message: "permission denied" };
    render(<AliasDrawer open onOpenChange={() => undefined} />);
    fireEvent.click(await screen.findByText("Pistachio Roll"));
    expect(await screen.findByText("Aliases could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText("legacy roll")).not.toBeInTheDocument();
    expect(screen.queryByText(/active alias/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /AI: Suggest/ })).toBeDisabled();

    aliasReadError = null;
    let release: () => void = () => undefined;
    aliasReadGate = new Promise<void>((resolve) => { release = () => { resolve(); }; });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(screen.getByRole("status")).toHaveTextContent("Loading aliases");
    expect(screen.queryByText(/No aliases yet|active alias/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /AI: Suggest/ })).toBeDisabled();
    release();
    await screen.findByText("governed roll");
    expect(screen.getByText("legacy roll")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /AI: Suggest/ })).toBeEnabled();
  });
});
