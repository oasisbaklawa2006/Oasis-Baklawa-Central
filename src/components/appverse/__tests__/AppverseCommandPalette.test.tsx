import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { Home, Package } from "lucide-react";
import AppverseCommandPalette, { type CommandPaletteSection } from "../AppverseCommandPalette";

const sections: CommandPaletteSection[] = [
  {
    title: "Command",
    items: [
      { to: "/admin", icon: Home, label: "App-Verse Home" },
      { to: "/admin/order-management", icon: Package, label: "Order Management" },
    ],
  },
];

function renderPalette(open: boolean, onOpenChange = vi.fn()) {
  const router = createMemoryRouter(
    [{ path: "*", element: <AppverseCommandPalette open={open} onOpenChange={onOpenChange} sections={sections} /> }],
    { initialEntries: ["/admin"] },
  );
  render(<RouterProvider router={router} />);
  return { router, onOpenChange };
}

describe("AppverseCommandPalette", () => {
  it("renders only the sections/items it was given -- never invents a destination", () => {
    renderPalette(true);
    expect(screen.getByText("App-Verse Home")).toBeInTheDocument();
    expect(screen.getByText("Order Management")).toBeInTheDocument();
    expect(screen.queryByText("Finance")).not.toBeInTheDocument();
  });

  it("shows the no-results state when the filter matches nothing (H06)", () => {
    renderPalette(true);
    const input = screen.getByPlaceholderText("Jump to a workspace, board, or tool...");
    fireEvent.change(input, { target: { value: "zzz-nonexistent-zzz" } });
    expect(screen.getByText("No matching destination for this role.")).toBeInTheDocument();
  });

  it("navigates and closes on selecting an item", async () => {
    const { router, onOpenChange } = renderPalette(true);
    fireEvent.click(screen.getByText("Order Management"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(router.state.location.pathname).toBe("/admin/order-management");
  });

  it("renders nothing visible when closed", () => {
    renderPalette(false);
    expect(screen.queryByPlaceholderText("Jump to a workspace, board, or tool...")).not.toBeInTheDocument();
  });
});
