import { describe, expect, it } from "vitest";
import { withRequestFormMessage } from "../requestFormMessage";

describe("request form message", () => {
  it("adds the public form link once and keeps what staff already typed", () => {
    const once = withRequestFormMessage("Hello.", "https://central.example");
    expect(once).toMatch(/^Hello\. Please fill in .*https:\/\/central\.example\/buyer\/access-request$/);
    expect(withRequestFormMessage(once, "https://central.example")).toBe(once);
  });
});
