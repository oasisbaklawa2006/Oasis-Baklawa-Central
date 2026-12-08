import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import AppverseMobileWorkspaceMenu from "../AppverseMobileWorkspaceMenu";
import type { AppVerseGrantedModule } from "@/lib/appverse/roleAccess";

function renderMenu(allowedModules: readonly AppVerseGrantedModule[], open = true, onOpenChange = vi.fn()) {
  const router = createMemoryRouter([
    {
      path: "*",
      element: <AppverseMobileWorkspaceMenu allowedModules={allowedModules} open={open} onOpenChange={onOpenChange} />,
    },
  ]);
  render(<RouterProvider router={router} />);
  return { router, onOpenChange };
}

describe("AppverseMobileWorkspaceMenu (H08)", () => {
  it("lists every permitted workspace when the role is granted everything", () => {
    renderMenu(["*"] as unknown as AppVerseGrantedModule[]);
    expect(screen.getByRole("link", { name: /Home/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Customers & Sales/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Governance/ })).toBeInTheDocument();
  });

  it("never renders a workspace the role is not granted", () => {
    renderMenu(["dashboard"] as unknown as AppVerseGrantedModule[]);
    expect(screen.getByRole("link", { name: /Home/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Governance/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Products & Catalogue/ })).not.toBeInTheDocument();
  });

  it("closes the menu when a workspace link is activated", () => {
    const onOpenChange = vi.fn();
    renderMenu(["*"] as unknown as AppVerseGrantedModule[], true, onOpenChange);
    fireEvent.click(screen.getByRole("link", { name: /Governance/ }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
