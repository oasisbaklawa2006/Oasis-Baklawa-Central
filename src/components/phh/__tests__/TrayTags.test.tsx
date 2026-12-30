// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TrayTags from "../TrayTags";

vi.mock("jsbarcode", () => ({ default: vi.fn() }));
afterEach(cleanup);

describe("TrayTags", () => {
  it("prints one tag per tray", async () => {
    let tags = 0;
    vi.stubGlobal("print", () => { tags = document.querySelectorAll("#tray-labels .tray-label").length; });
    render(<TrayTags batchCode="OAS-AR-261230-A-0001" product="Midya" />);
    fireEvent.change(screen.getByLabelText("Trays"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: /Print tray tags/ }));
    await waitFor(() => { expect(tags).toBe(3); });
    vi.unstubAllGlobals();
  });

  it("will not print without a sensible tray count", () => {
    render(<TrayTags batchCode="OAS-1" product="Midya" />);
    fireEvent.change(screen.getByLabelText("Trays"), { target: { value: "0" } });
    expect(screen.getByRole("button", { name: /Print tray tags/ }).hasAttribute("disabled")).toBe(true);
  });
});
