// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TrayTags from "../TrayTags";

vi.mock("jsbarcode", () => ({ default: vi.fn() }));
const api = vi.hoisted(() => ({ find: vi.fn(), log: vi.fn() }));
vi.mock("@/lib/departmentHead/tagPrint", () => ({ findTagBatch: api.find, logTagPrint: api.log }));
beforeEach(() => {
  api.find.mockResolvedValue({ id: "b1", madeOn: "2026-12-30", useBy: "2027-01-06" });
  api.log.mockResolvedValue("logged");
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("TrayTags", () => {
  it("prints one tag per tray", async () => {
    let tags = 0;
    vi.stubGlobal("print", () => { tags = document.querySelectorAll("#tray-labels .tray-label").length; });
    render(<TrayTags batchCode="OAS-AR-261230-A-0001" product="Midya" />);
    fireEvent.change(screen.getByLabelText("Trays"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: /Print tray tags/ }));
    await waitFor(() => { expect(tags).toBe(3); });
  });

  it("puts the use-by date on the tag", async () => {
    let text = "";
    vi.stubGlobal("print", () => { text = document.querySelector("#tray-labels")?.textContent ?? ""; });
    render(<TrayTags batchCode="OAS-1" product="Midya" />);
    fireEvent.click(screen.getByRole("button", { name: /Print tray tags/ }));
    await waitFor(() => { expect(text).toContain("Made 2026-12-30 · Use by 2027-01-06"); });
  });

  it("asks why before printing a batch again", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    api.log.mockResolvedValueOnce("reason-needed");
    render(<TrayTags batchCode="OAS-1" product="Midya" />);
    const button = screen.getByRole("button", { name: /Print tray tags/ });
    fireEvent.click(button);
    const reason = await screen.findByLabelText("Reason for reprint");
    expect(print).not.toHaveBeenCalled();
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.change(reason, { target: { value: "Tag torn" } });
    fireEvent.click(button);
    await waitFor(() => { expect(print).toHaveBeenCalledTimes(1); });
    expect(api.log.mock.calls[1]?.[2]).toBe("Tag torn");
  });

  it("does not print when the log cannot be written", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    api.log.mockRejectedValueOnce(new Error("offline"));
    render(<TrayTags batchCode="OAS-1" product="Midya" />);
    fireEvent.click(screen.getByRole("button", { name: /Print tray tags/ }));
    expect(await screen.findByText("Not printed. offline")).toBeTruthy();
    expect(print).not.toHaveBeenCalled();
  });

  it("will not print without a sensible tray count", () => {
    render(<TrayTags batchCode="OAS-1" product="Midya" />);
    fireEvent.change(screen.getByLabelText("Trays"), { target: { value: "0" } });
    expect(screen.getByRole("button", { name: /Print tray tags/ }).hasAttribute("disabled")).toBe(true);
  });
});
