import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import NotFound from "@/pages/NotFound";

describe("page not found", () => {
  it("returns to the start page without reloading the app", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <MemoryRouter initialEntries={["/nowhere"]}>
        <Routes>
          <Route path="/" element={<p>start page</p>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Return to Home" }));
    expect(screen.getByText("start page")).toBeTruthy();
    vi.restoreAllMocks();
  });
});
