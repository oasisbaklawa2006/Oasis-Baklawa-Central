import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ShowFirst from "../ShowFirst";

const rows = (n: number) => Array.from({ length: n }, (_, i) => <p key={i}>row {i + 1}</p>);

describe("ShowFirst", () => {
  it("shows the first rows and the rest on request", () => {
    render(<ShowFirst>{rows(8)}</ShowFirst>);
    expect(screen.queryByText("row 6")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all 8" }));
    expect(screen.getByText("row 8")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.queryByText("row 6")).toBeNull();
  });

  it("adds no button to a short list", () => {
    render(<ShowFirst>{rows(5)}</ShowFirst>);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
