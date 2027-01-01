import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function source(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

describe("Point 80 finance hold/release surface guard", () => {
  it("FinanceGovernanceBoard has no clearance lane of its own and holds go through Core's hold contract", () => {
    const page = source("src/pages/admin/FinanceGovernanceBoard.tsx");
    // The owner approved removing the old clearance cards (1 Jan 2027). Clearance is granted in Finance.
    expect(page).not.toContain("executeFinanceControlWrite");
    expect(page).not.toContain("createFinanceGovernanceBundle");
    expect(page).toContain("<FinanceHoldsPanel />");
    expect(page).not.toContain("aal2Verified: false");
    expect(page).not.toContain("place_finance_commercial_hold_v1");
    const holds = source("src/components/admin/FinanceHoldsPanel.tsx");
    expect(holds).toContain("financeHoldContract");
    expect(holds).not.toMatch(/\.(insert|update|upsert|delete)\(/);
    expect(page).not.toContain("bundle.service.commercialRelease");
    expect(page).not.toContain("bundle.service.startReview");
    expect(page).not.toContain("bundle.service.placeHold");
    expect(page).not.toContain("bundle.service.releaseHold");
  });

  it("createFinanceGovernanceBundle blocks shadow writes outside test demo mode", () => {
    const bundle = source("src/lib/finance-governance/createFinanceGovernanceBundle.ts");
    const service = source("src/lib/finance-governance/financeGovernanceService.ts");
    expect(bundle).toContain("resolvePoint80ControlBoundary");
    expect(bundle).toContain("controlMode: controlBoundary.persistenceMode");
    expect(service).toContain("assertCoreWriteAuthority");
  });

  it("finance-governance service remains projection-only and is not imported by FinanceReleaseBoard", () => {
    const releaseBoard = source("src/pages/admin/FinanceReleaseBoard.tsx");
    expect(releaseBoard).toContain("verifyPayment");
    expect(releaseBoard).toContain("releaseOrderToInProduction");
    expect(releaseBoard).not.toContain("createFinanceGovernanceService");
    expect(releaseBoard).not.toContain("finance_review_evidence");
  });

  it("AdminFinance does not offer restore_order_financials, which Core refuses to signed-in users", () => {
    const page = source("src/pages/admin/AdminFinance.tsx");
    expect(page).not.toContain("restore_order_financials");
    expect(page).not.toContain("executeFinanceControlWrite");
  });

  it("order authority still gates production release through PF-6C clearance", () => {
    const authority = source("src/lib/order-authority/orderAuthorityClient.ts");
    expect(authority).toContain("ensureFinanceOperationsClearance");
    expect(authority).toContain("decideFinanceOperationsClearance");
  });
});
