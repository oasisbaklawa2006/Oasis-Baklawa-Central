import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import FinanceGovernanceBoard from "@/pages/admin/FinanceGovernanceBoard";

vi.mock("@/components/admin/FinanceHoldsPanel", () => ({ default: () => <div>Order holds</div> }));

describe("FinanceGovernanceBoard", () => {
  it("keeps order holds and offers no clearance buttons", () => {
    render(<MemoryRouter><FinanceGovernanceBoard /></MemoryRouter>);
    expect(screen.getByText("Order holds")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /clearance/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Finance" })).toHaveAttribute("href", "/admin/finance");
  });
});
