import { afterEach, describe, expect, it } from "vitest";
import { hasOpenModalDialog } from "../openModal";

afterEach(() => {
  document.body.replaceChildren();
});

function add(html: string) {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.appendChild(host);
}

describe("hasOpenModalDialog", () => {
  it("is false with no dialog", () => {
    expect(hasOpenModalDialog()).toBe(false);
  });

  it("is true for an open dialog and an open alert dialog", () => {
    add('<div role="dialog" data-state="open"></div>');
    expect(hasOpenModalDialog()).toBe(true);
    document.body.replaceChildren();
    add('<div role="alertdialog" data-state="open"></div>');
    expect(hasOpenModalDialog()).toBe(true);
  });

  it("ignores closed dialogs", () => {
    add('<div role="dialog" data-state="closed"></div>');
    expect(hasOpenModalDialog()).toBe(false);
  });
});
