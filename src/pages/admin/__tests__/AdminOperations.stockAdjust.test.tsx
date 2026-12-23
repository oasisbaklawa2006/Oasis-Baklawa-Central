import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { createFakeDb, FakeResult } from "@/test/fakeSupabaseWrites";
import AdminOperations from "../AdminOperations";

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createFakeDb>,
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock("@/integrations/supabase/client", async () => {
  h.db = (await import("@/test/fakeSupabaseWrites")).createFakeDb();
  return { supabase: h.db.client };
});
vi.mock("@/components/TopNavBar", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: h.toast }));

let stockRead: FakeResult;
let readBack: FakeResult | undefined;
let stockWrite: FakeResult;
let logWrite: FakeResult;

beforeEach(() => {
  vi.clearAllMocks();
  h.db.reset();
  stockRead = { data: { id: "s1", quantity: 12 } };
  readBack = undefined;
  stockWrite = { data: [{ id: "s1" }] };
  logWrite = { data: [{ id: "a1" }] };
  h.db.respondWith((call) => {
    if (call.table === "products") return { data: [{ id: "p1", name: "Pista Baklawa", factory_inventory: [{ quantity: 10 }] }] };
    if (call.table === "factory_inventory") return call.op !== "select" ? stockWrite : (h.db.writes("factory_inventory").length > 0 && readBack) || stockRead;
    if (call.table === "inventory_adjustments") return logWrite;
    return { data: [], count: 0 };
  });
});

async function addFive() {
  render(<MemoryRouter><AdminOperations /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Ready Goods" }));
  fireEvent.click(await screen.findByRole("button", { name: "Adjust" }));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "5" } });
  const buttons = screen.getAllByRole("button");
  const cancel = screen.getByRole("button", { name: "Cancel" });
  fireEvent.click(buttons[buttons.indexOf(cancel) + 1]);
}

describe("AdminOperations stock adjustment", () => {
  it("adds to the live quantity and guards against a concurrent change", async () => {
    await addFive();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Ready Goods Store updated"));
    const [update] = h.db.writes("factory_inventory");
    expect(update.payload).toMatchObject({ quantity: 17 });
    expect(update.filters).toContainEqual(["eq", "quantity", 12]);
  });

  it.each([
    ["the update matches no rows", () => { stockWrite = { data: [] }; }],
    ["the update is rejected", () => { stockWrite = { data: null, error: { message: "denied" } }; }],
    ["the current stock cannot be read", () => { stockRead = { data: null, error: { message: "offline" } }; }],
  ])("shows failure and writes no adjustment record when %s", async (_name, arrange) => {
    arrange();
    await addFive();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Stock not updated")));
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(h.db.writes("inventory_adjustments")).toEqual([]);
  });

  it("warns instead of reporting success when only the stock was saved", async () => {
    logWrite = { data: null, error: { message: "denied" } };
    await addFive();
    await waitFor(() => expect(h.toast.warning).toHaveBeenCalledWith(
      expect.stringContaining("adjustment record was not saved"), expect.anything(),
    ));
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("treats a saved write with a lost response as saved, so it is not repeated", async () => {
    stockWrite = { data: null, error: { message: "Failed to fetch" } };
    readBack = { data: { quantity: 17 } };
    await addFive();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Ready Goods Store updated"));
    expect(h.db.writes("inventory_adjustments")).toHaveLength(1);
  });

  it.each([
    ["the quantity is neither the old nor the new one", { data: { quantity: 20 } }],
    ["the quantity cannot be read back", { data: null, error: { message: "offline" } }],
  ])("closes the form without claiming a result when %s", async (_name, result) => {
    stockWrite = { data: null, error: { message: "Failed to fetch" } };
    readBack = result;
    await addFive();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("could not be confirmed"), expect.anything()));
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(h.db.writes("inventory_adjustments")).toEqual([]);
  });

  it("blocks another adjustment until the quantity has been read again", async () => {
    stockWrite = { data: null, error: { message: "Failed to fetch" } };
    readBack = { data: null, error: { message: "offline" } };
    await addFive();
    const check = await screen.findByRole("button", { name: "Check quantity" });
    expect(screen.queryByRole("button", { name: "Adjust" })).not.toBeInTheDocument();

    fireEvent.click(check);
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("could not be read")));
    expect(screen.queryByRole("button", { name: "Adjust" })).not.toBeInTheDocument();

    readBack = { data: { quantity: 17 } };
    fireEvent.click(screen.getByRole("button", { name: "Check quantity" }));
    expect(await screen.findByRole("button", { name: "Adjust" })).toBeInTheDocument();
    expect(screen.getByText("17 in stock")).toBeInTheDocument();
    expect(h.db.writes("factory_inventory")).toHaveLength(1);
  });
});
