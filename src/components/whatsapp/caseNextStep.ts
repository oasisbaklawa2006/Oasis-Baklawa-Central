/** The one step offered on the case card. It only moves the operator to the governed control; it writes nothing. */
export type CaseStepTarget = "identity" | "order" | "reply";

export interface CaseNextStep {
  label: string;
  target: CaseStepTarget;
}

export function nextCaseStep(input: { companyId?: string | null; status?: string | null; caseType?: string | null }): CaseNextStep | null {
  if (input.status === "CLOSED" || input.status === "CANCELLED") return null;
  if (!input.companyId) return { label: "Confirm customer", target: "identity" };
  if (/ORDER/.test(input.caseType ?? "")) return { label: "Check the order", target: "order" };
  return { label: "Reply", target: "reply" };
}

/** Opens every folded section around the control, then brings it into view. */
export function goToCaseStep(root: HTMLElement | null, target: string): void {
  const selector = target === "reply" ? "[data-operator-inbox-reply-composer] textarea" : `[data-case-step="${target}"]`;
  const element = root?.querySelector<HTMLElement>(selector) ?? document.querySelector<HTMLElement>(selector);
  if (!element) return;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
  }
  element.scrollIntoView?.({ block: "start", behavior: "smooth" });
  if (target === "reply") element.focus({ preventScroll: true });
}
