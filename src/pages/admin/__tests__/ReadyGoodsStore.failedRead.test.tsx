import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import ReadyGoodsStore from "../ReadyGoodsStore";

vi.mock("@/integrations/supabase/client", () => {
  const failed = { data: null, error: { message: "read refused" } };
  const query: unknown = new Proxy(
    {},
    { get: (_t, name) => (name === "then" ? (done: (value: unknown) => void) => { done(failed); } : () => query) },
  );
  const channel: unknown = new Proxy({}, { get: () => () => channel });
  return { supabase: { from: () => query, rpc: () => query, channel: () => channel, removeChannel: () => {} } };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ role: "super_admin", user: { id: "u1" } }) }));

describe("Ready Goods when the read fails", () => {
  it("does not report zero stock or no demand", async () => {
    render(
      <MemoryRouter>
        <ReadyGoodsStore />
      </MemoryRouter>,
    );
    await screen.findByText(/RGS contracts could not be read/);
    await screen.findByText("Demand could not be read. Refresh to try again.");
    expect(screen.queryByText("No RGS demand matches this queue.")).toBeNull();
    expect(screen.queryByText("0 SKUs")).toBeNull();
    // The tiles must read as unknown, not as a number formatter applied to a dash.
    expect(screen.queryByText("NaN")).toBeNull();
    expect(screen.getAllByText("—")).toHaveLength(4);
  });
});
