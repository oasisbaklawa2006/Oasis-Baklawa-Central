import { describe, expect, it } from "vitest";
import { canUseAuthenticator } from "@/lib/auth/staffAuthenticatorRoles";
import { coreErrorText } from "@/lib/coreErrorText";

describe("coreErrorText", () => {
  it.each([
    ["ORDER_PAYMENT_AAL2_REQUIRED", /authenticator code/],
    ["NOT_AUTHORIZED: dispatch proof authority required", /^Your role can't do this\.$/],
    ["the declaring source actor cannot also receive", /can't also receive/],
    ["TypeError: Failed to fetch", /No connection/],
  ])("turns %s into something staff can act on", (code, sentence) => {
    expect(coreErrorText(new Error(code))).toMatch(sentence);
  });

  it("keeps an unknown code only as a trace, and leaves plain sentences alone", () => {
    expect(coreErrorText({ message: "SOME_NEW_REFUSAL: x" }, "Not saved.")).toBe("Not saved. (SOME_NEW_REFUSAL)");
    expect(coreErrorText("Lock every carton first")).toBe("Lock every carton first");
    expect(coreErrorText(null, "Not saved.")).toBe("Not saved.");
  });
});

describe("canUseAuthenticator", () => {
  it.each(["SUPER_ADMIN", "OWNER", "ADMIN", "FINANCE_HEAD", "FINANCE_EXEC"])("lets %s set one up, because Core asks them for it", (role) => {
    expect(canUseAuthenticator(role)).toBe(true);
  });
  it.each(["SALES_EXECUTIVE", "DISPATCH_MANAGER", null, undefined])("does not offer it to %s", (role) => {
    expect(canUseAuthenticator(role)).toBe(false);
  });
});
