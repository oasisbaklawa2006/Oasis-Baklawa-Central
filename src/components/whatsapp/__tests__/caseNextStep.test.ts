import { describe, expect, it } from "vitest";
import { goToCaseStep, nextCaseStep } from "../caseNextStep";

describe("nextCaseStep", () => {
  it("asks for the customer before anything else", () => {
    expect(nextCaseStep({ companyId: null, caseType: "NEW_ORDER" })?.target).toBe("identity");
  });
  it("sends a confirmed order case to the order", () => {
    expect(nextCaseStep({ companyId: "c1", caseType: "NEW_ORDER" })?.target).toBe("order");
  });
  it("otherwise offers a reply", () => {
    expect(nextCaseStep({ companyId: "c1", caseType: "COMPLAINT" })?.target).toBe("reply");
  });
  it("offers nothing on a closed case", () => {
    expect(nextCaseStep({ companyId: "c1", status: "CLOSED" })).toBeNull();
  });
});

describe("goToCaseStep", () => {
  it("opens every folded section around the control", () => {
    document.body.innerHTML = '<div id="r"><details id="more"><details id="who" data-case-step="identity"></details></details></div>';
    goToCaseStep(document.getElementById("r"), "identity");
    expect((document.getElementById("more") as HTMLDetailsElement).open).toBe(true);
    expect((document.getElementById("who") as HTMLDetailsElement).open).toBe(true);
  });
});
