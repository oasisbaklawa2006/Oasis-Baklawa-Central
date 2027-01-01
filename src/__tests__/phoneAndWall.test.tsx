import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PhoneCards } from "@/components/admin/PhoneCards";
import { source } from "./sources";

// Audit P2-06, P2-05, P1-04.
describe("phone table cards", () => {
  it("labels each cell with its column heading, including rows that arrive later", async () => {
    const table = (rows: string[]) => (
      <PhoneCards>
        <table>
          <thead><tr><th>Product</th><th>Price</th></tr></thead>
          <tbody>{rows.map((name) => <tr key={name}><td>{name}</td><td>100</td></tr>)}</tbody>
        </table>
      </PhoneCards>
    );
    const view = render(table([]));
    view.rerender(table(["Baklawa"]));
    await waitFor(() => expect(screen.getByText("Baklawa")).toHaveAttribute("data-label", "Product"));
    expect(screen.getByText("100")).toHaveAttribute("data-label", "Price");
  });

  it.each([
    "pages/admin/AdminPricing.tsx",
    "pages/admin/AdminUsers.tsx",
    "pages/admin/ThirdPartyPackingMaterialCatalogue.tsx",
    "pages/admin/RgsProductionDemandPlanner.tsx",
    "pages/admin/RgsReports.tsx",
    "pages/admin/OrderManagement.tsx",
  ])("%s stacks its table on a phone", (path) => {
    expect(source(path)).toMatch(/<PhoneCards\b/);
  });
});

describe("help and wall screens", () => {
  it("keeps Help in the header instead of floating over the page", () => {
    expect(source("components/AdminHelpSidebar.tsx")).not.toMatch(/data-help-fab/);
    expect(source("components/AdminLayout.tsx")).toMatch(/aria-label="Help"/);
  });

  it.each(["components/stores/StoreWall.tsx", "pages/admin/ThreePgsTV.tsx"])("%s uses the charcoal wall background", (path) => {
    expect(source(path)).not.toMatch(/TvStage className="[^"]*bg-\[#2D2420\]/);
  });
});

// Audit P2-03, P2-07.
describe("long pages and the menu", () => {
  it.each([
    "inventory-receiving", "inventory-bins", "3pgs-procurement-queue", "3pgs-visibility", "3pgs-mobile-urgent",
    "3pcs-store", "intelligence", "target-vs-actual", "sales-hub",
  ])("lists %s in the menu", (path) => {
    expect(source("components/AdminLayout.tsx")).toContain(`to: "/admin/${path}"`);
  });

  it.each([
    "pages/admin/DisplayManagement.tsx",
    "pages/admin/LiveWorkQueues.tsx",
    "pages/admin/ThreePgsCommandCentre.tsx",
  ])("%s folds reference sections away", (path) => {
    expect(source(path)).toMatch(/<details\b/);
  });
});
