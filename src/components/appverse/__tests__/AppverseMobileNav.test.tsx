import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { Package } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import AppverseMobileNav from "../AppverseMobileNav";
import { findActiveSection, getTabSections, type AdminNavKey, type AdminNavSection } from "../adminNavModel";

const section = (key: AdminNavKey, ...paths: string[]): AdminNavSection => ({
  key,
  title: key,
  shortTitle: key,
  icon: Package,
  items: paths.map((to) => ({ to, icon: Package, label: to, moduleKey: "dashboard" })),
});

const sections = [
  section("home", "/admin"),
  section("orders", "/admin/order-management"),
  section("production", "/admin/order-management?view=production"),
  section("dispatch", "/admin/dispatch-mgmt"),
  section("finance", "/admin/accounts-release", "/admin/finance"),
];

describe("phone tabs", () => {
  it("puts the role's own work first", () => {
    expect(getTabSections(sections, "FINANCE_HEAD").map((s) => s.key)).toEqual(["finance", "orders", "production"]);
    expect(getTabSections(sections, "DISPATCH_MANAGER")[0].key).toBe("dispatch");
  });

  it("tells an order board view apart from the pipeline", () => {
    expect(findActiveSection(sections, "/admin/order-management", "?view=production")).toBe("production");
    expect(findActiveSection(sections, "/admin/order-management", "")).toBe("orders");
    expect(findActiveSection(sections, "/admin/finance", "")).toBe("finance");
  });

  it("opens the full menu", () => {
    const onOpenMenu = vi.fn();
    const router = createMemoryRouter([
      { path: "*", element: <AppverseMobileNav sections={sections} role="ADMIN" onOpenMenu={onOpenMenu} /> },
    ]);
    render(<RouterProvider router={router} />);
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(onOpenMenu).toHaveBeenCalled();
  });
});
