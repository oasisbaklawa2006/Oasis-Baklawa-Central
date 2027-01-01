import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminBoms from "@/pages/admin/AdminBoms";

const h = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/lib/boms/boms", async (actual) => ({ ...(await actual<typeof import("@/lib/boms/boms")>()), loadBoms: h.load }));

const bom = { productId: "p1", name: "Gift box", sku: "GB-1", parts: [{ key: "c1", name: "Ribbon", sku: null, quantity: 2, store: "3PGS" }] };
const show = (kind: "internal_bom" | "hamper_bom") => render(<MemoryRouter><AdminBoms kind={kind} /></MemoryRouter>);

describe("BOM pages", () => {
  beforeEach(() => { h.load.mockReset().mockResolvedValue([bom]); });

  it.each([["internal_bom", "Packaging BOMs"], ["hamper_bom", "Assembly BOMs"]] as const)("%s reads its own kind", async (kind, title) => {
    show(kind);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(await screen.findByText("Gift box")).toBeInTheDocument();
    expect(h.load).toHaveBeenCalledWith(kind);
  });

  it("totals the material for the quantity entered", async () => {
    show("internal_bom");
    fireEvent.change(await screen.findByLabelText("How many Gift box"), { target: { value: "25" } });
    const totals = screen.getByRole("region", { name: "Material needed" });
    expect(totals).toHaveTextContent("Ribbon");
    expect(totals).toHaveTextContent("50");
  });

  it("filters by product or part", async () => {
    show("internal_bom");
    await screen.findByText("Gift box");
    fireEvent.change(screen.getByLabelText("Search product or part"), { target: { value: "zzz" } });
    expect(screen.queryByText("Gift box")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search product or part"), { target: { value: "ribb" } });
    expect(screen.getByText("Gift box")).toBeInTheDocument();
  });

  it("says so when there is no BOM, and when the read fails", async () => {
    h.load.mockResolvedValue([]);
    show("hamper_bom");
    expect(await screen.findByText(/No assembly BOM has been entered yet/)).toBeInTheDocument();
    h.load.mockRejectedValue(new Error("The bills of materials could not be read. Try again."));
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be read");
  });
});
