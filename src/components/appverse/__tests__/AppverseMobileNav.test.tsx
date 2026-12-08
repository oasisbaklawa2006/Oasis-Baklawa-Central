import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it } from "vitest";
import AppverseMobileNav from "../AppverseMobileNav";
import type { AppVerseGrantedModule } from "@/lib/appverse/roleAccess";

function renderNav(allowedModules: readonly AppVerseGrantedModule[]) {
  const router = createMemoryRouter([
    { path: "*", element: <AppverseMobileNav allowedModules={allowedModules} /> },
  ]);
  render(<RouterProvider router={router} />);
}

describe("AppverseMobileNav", () => {
  it("shows no More tab when every permitted workspace already fits in the bar", () => {
    renderNav(["dashboard", "cmd_war_room"] as unknown as AppVerseGrantedModule[]);
    expect(screen.queryByRole("button", { name: /More/ })).not.toBeInTheDocument();
  });

  it("shows a More tab, which opens the full H08 workspace menu, when the role is granted more workspaces than fit", () => {
    renderNav(["*"] as unknown as AppVerseGrantedModule[]);
    const moreButton = screen.getByRole("button", { name: /More/ });
    expect(moreButton).toBeInTheDocument();
    fireEvent.click(moreButton);
    expect(screen.getByTestId("mobile-workspace-menu")).toBeInTheDocument();
  });
});
