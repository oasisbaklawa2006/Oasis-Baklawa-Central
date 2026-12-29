import { describe, expect, it, vi } from "vitest";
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
    Element.prototype.scrollIntoView = vi.fn();
    document.body.innerHTML = '<div id="r"><details id="more"><details id="who" data-case-step="identity"></details></details></div>';
    goToCaseStep(document.getElementById("r"), "identity");
    const opened = Array.from(document.querySelectorAll("details"), (section) => section.open);
    expect(opened).toEqual([true, true]);
  });
});
