import { afterEach, describe, expect, it } from "vitest";
import { hasOpenModalDialog } from "../openModal";

afterEach(() => {
  document.body.replaceChildren();
});

function add(role: "dialog" | "alertdialog", state: "open" | "closed") {
  const host = document.createElement("div");
  host.setAttribute("role", role);
  host.setAttribute("data-state", state);
  document.body.appendChild(host);
}

describe("hasOpenModalDialog", () => {
  it("is false with no dialog", () => {
    expect(hasOpenModalDialog()).toBe(false);
  });

  it("is true for an open dialog and an open alert dialog", () => {
    add("dialog", "open");
    expect(hasOpenModalDialog()).toBe(true);
    document.body.replaceChildren();
    add("alertdialog", "open");
    expect(hasOpenModalDialog()).toBe(true);
  });

  it("ignores closed dialogs", () => {
    add("dialog", "closed");
    expect(hasOpenModalDialog()).toBe(false);
  });
});
