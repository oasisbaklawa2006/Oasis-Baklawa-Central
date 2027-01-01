import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import FinanceGovernanceBoard from "@/pages/admin/FinanceGovernanceBoard";

vi.mock("@/components/admin/FinanceHoldsPanel", () => ({ default: () => <div>Order holds</div> }));
vi.mock("@/components/admin/OperationsClearancePanel", () => ({ default: () => <div>Clearances in force</div> }));

describe("FinanceGovernanceBoard", () => {
  it("keeps order holds and the clearances in force", () => {
    render(<MemoryRouter><FinanceGovernanceBoard /></MemoryRouter>);
    expect(screen.getByText("Order holds")).toBeInTheDocument();
    expect(screen.getByText("Clearances in force")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Finance" })).toHaveAttribute("href", "/admin/finance");
  });
});
