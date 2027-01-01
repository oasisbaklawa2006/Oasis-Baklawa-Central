import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import StoreCoordination from "@/pages/admin/StoreCoordination";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () =>
        Promise.resolve({
          data: [
            { quantity: 12, last_updated: null, product: { id: "p1", name: "Pistachio Baklawa", sku: "A", default_store: null } },
            { quantity: null, last_updated: null, product: { id: "p2", name: "Cashew Finger", sku: "B", default_store: null } },
          ],
          error: null,
        }),
    }),
  },
}));

describe("StoreCoordination", () => {
  it("shows stock without forms that save nothing", async () => {
    render(<MemoryRouter><StoreCoordination /></MemoryRouter>);
    expect(await screen.findByText("Pistachio Baklawa")).toBeInTheDocument();
    expect(screen.getByText("not counted")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save|submit|reserv/i })).not.toBeInTheDocument();
  });
});
