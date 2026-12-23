import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { createFakeDb } from "@/test/fakeSupabaseWrites";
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

const saved = { data: { product_id: "p1", new_quantity: 17 }, error: null };
const lost = { data: null, error: { code: "", message: "TypeError: Failed to fetch" } };
const denied = { data: null, error: { code: "42501", message: "STOCK_ADJUST_STAFF_REQUIRED" } };

beforeEach(() => {
  vi.clearAllMocks();
  h.db.reset();
  h.db.client.rpc.mockReset();
  h.db.respondWith((call) => call.table === "products"
    ? { data: [{ id: "p1", name: "Pista Baklawa", factory_inventory: [{ quantity: 10 }] }] }
    : { data: [], count: 0 });
});

const save = () => {
  // The save button sits right after Cancel and has no text while it is busy.
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }).nextElementSibling as HTMLElement);
};
async function addFive() {
  render(<MemoryRouter><AdminOperations /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Ready Goods" }));
  fireEvent.click(await screen.findByRole("button", { name: "Adjust" }));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "5" } });
  save();
}
const sent = (call: number) => h.db.client.rpc.mock.calls.at(call)?.[1];

describe("AdminOperations stock adjustment", () => {
  it("saves through Core in one call and writes no table itself", async () => {
    h.db.client.rpc.mockResolvedValue(saved);
    await addFive();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Pista Baklawa: 17 in stock now."));
    expect(h.db.client.rpc).toHaveBeenCalledTimes(1);
    expect(sent(0)).toMatchObject({ p_product_id: "p1", p_adjustment_type: "excess_production", p_quantity: 5 });
    expect(h.db.writes()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  });

  it("shows the reason and keeps the form editable when Core rejects the change", async () => {
    h.db.client.rpc.mockResolvedValue(denied);
    await addFive();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Stock not updated")));
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("spinbutton")).toBeEnabled();
  });

  it("retries an unconfirmed change with the same key and amount, even after closing the form", async () => {
    h.db.client.rpc.mockResolvedValueOnce(lost).mockResolvedValueOnce(saved);
    await addFive();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("could not be confirmed"), expect.anything()));
    expect(screen.getByRole("spinbutton")).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Adjust" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Finish last change" }));
    expect(screen.getByRole("spinbutton")).toHaveValue(5);
    save();

    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(sent(1)).toEqual(sent(0));
    expect(await screen.findByRole("button", { name: "Adjust" })).toBeInTheDocument();
  });

  it("keeps an unconfirmed change locked when its retry is rejected", async () => {
    h.db.client.rpc.mockResolvedValueOnce(lost).mockResolvedValueOnce(denied);
    await addFive();
    await waitFor(() => expect(screen.getByRole("spinbutton")).toBeDisabled());
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
    save();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(2));
    expect(h.toast.error.mock.lastCall?.[0]).toContain("still not confirmed");
    expect(screen.getByRole("spinbutton")).toBeDisabled();
  });

  it("uses a new key for each separate change", async () => {
    h.db.client.rpc.mockResolvedValue(saved);
    await addFive();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole("button", { name: "Adjust" }));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "5" } });
    save();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(2));
    expect(sent(1).p_idempotency_key).not.toBe(sent(0).p_idempotency_key);
  });

  it("does not send wastage to Core", async () => {
    render(<MemoryRouter><AdminOperations /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Ready Goods" }));
    fireEvent.click(await screen.findByRole("button", { name: "Adjust" }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "wastage" } });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "5" } });
    save();
    expect(h.toast.error).toHaveBeenCalled();
    expect(h.db.client.rpc).not.toHaveBeenCalled();
  });
});
