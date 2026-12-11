import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let mockAuth = { user: { id: "finance-user" } as { id: string } | null, role: "FINANCE_HEAD" as string | null };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => mockAuth }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const held = vi.hoisted(() => {
  class FinanceActionHeldError extends Error { held = true as const; constructor() { super("This action is not enabled in this environment yet. Core has not granted execution of this governed action."); } }
  return { FinanceActionHeldError };
});
vi.mock("@/lib/order-authority/oaFinPay002Client", () => ({
  FinanceActionHeldError: held.FinanceActionHeldError,
  listWalletWithdrawals: vi.fn().mockResolvedValue([]),
  getRepaymentReview: vi.fn().mockResolvedValue({ rows: [], truncated: false }),
  getStagedPolicy: vi.fn(), publishStagedPolicy: vi.fn(), listOfflineDeclarations: vi.fn().mockResolvedValue([]), getAcceptedOrderPolicy: vi.fn(),
}));
const client = vi.hoisted(() => ({
  listBeneficiaries: vi.fn(), decideBeneficiary: vi.fn(), decideWithdrawal: vi.fn(), listReceipts: vi.fn(), postReceipt: vi.fn(), creditInvoiceVariance: vi.fn(),
  listOfflineWorkflow: vi.fn(), confirmCustody: vi.fn(), reviewCash: vi.fn(), markChequeDeposited: vi.fn(), realizeCheque: vi.fn(), dishonourCheque: vi.fn(),
  getCreditExposure: vi.fn(), setInvoiceDueDate: vi.fn(), reserveCreditExposure: vi.fn(), releaseCreditExposure: vi.fn(), reconcileDishonourHold: vi.fn(), proposeFinalInvoiceCreditTerm: vi.fn(),
}));
vi.mock("@/lib/order-authority/oaFinPay002ActionsClient", () => client);

import { OaFinPay002ActionCenter } from "../OaFinPay002ActionCenter";
import { StagedCommercialPolicyPanel } from "../StagedCommercialPolicyPanel";
import { getStagedPolicy, publishStagedPolicy, getRepaymentReview, type StagedPolicy } from "@/lib/order-authority/oaFinPay002Client";
import { inr, rupeesToMinor } from "@/lib/order-authority/oaFinPay002Format";

const company = "11111111-1111-4111-8111-111111111111";
const decl = "22222222-2222-4222-8222-222222222222";
const pending = [{ id: "33333333-3333-4333-8333-333333333333", holder: "Holder", bank: "Bank", ifsc: "HDFC0001234", last4: "9012", proofReference: "proof", state: "pending", submittedAt: "2026-12-10T10:00:00Z", decidedAt: null }];
const offline = (state: string, mode = "cheque_dd") => [{ declarationId: decl, mode, amountMinor: 60000, state, collectedByStaffId: null, receiptId: null, updatedAt: "2026-12-10T10:00:00Z" }];
const exposure = (gateEnabled: boolean) => ({ gateEnabled, sanctionedLimitMinor: 1000000, unpaidDispatchedMinor: 600000, activeReservedMinor: 0, headroomMinor: 400000, overdueCount: 2, unconfirmedDueDates: 1, reservations: [] });

function fill(label: string, value: string) { fireEvent.change(screen.getByLabelText(content => content.startsWith(label)), { target: { value } }); }
async function open(title: string) {
  await screen.findByText(title, { selector: "p" });
  const matches = screen.getAllByTestId("governed-action").filter(el => within(el).queryByText(title, { selector: "p" }));
  fireEvent.click(within(matches[0]).getByRole("button", { name: "Open" }));
}

beforeEach(() => {
  mockAuth = { user: { id: "finance-user" }, role: "FINANCE_HEAD" };
  for (const fn of Object.values(client)) fn.mockReset();
  client.listBeneficiaries.mockResolvedValue(pending);
  client.listReceipts.mockResolvedValue([]);
  client.listOfflineWorkflow.mockResolvedValue([]);
  client.getCreditExposure.mockResolvedValue(exposure(false));
});

describe("amount helpers", () => {
  it("converts rupees to paise exactly and rejects loose input", () => {
    expect(rupeesToMinor("199999.99")).toBe(19999999);
    expect(rupeesToMinor("1,10,000")).toBe(11000000);
    expect(rupeesToMinor("110,000")).toBe(11000000);
    expect(rupeesToMinor("1,10,000.50")).toBe(11000050);
    for (const bad of ["", "-1", "1.234", "abc", "1e5", "1,5", "1,00", "12,34,5", "1,10,00", ",100", "1,,000"]) expect(rupeesToMinor(bad)).toBeNull();
    expect(inr(19999999)).toContain("1,99,999.99");
  });
});

describe("OA-FIN-PAY-002 governed Finance action center", () => {
  it("renders nothing for a non-finance role", () => {
    mockAuth = { user: { id: "u" }, role: "DISPATCH_MANAGER" };
    const { container } = render(<OaFinPay002ActionCenter companyId={company} sections={["beneficiaries"]} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("is read-only for a Finance executive: facts shown, no approval controls", async () => {
    mockAuth = { user: { id: "u" }, role: "FINANCE_EXEC" };
    render(<OaFinPay002ActionCenter companyId={company} sections={["beneficiaries"]} />);
    expect(await screen.findByTestId("beneficiary-row")).toBeInTheDocument();
    expect(screen.getByText(/Read-only for your role/)).toBeInTheDocument();
    expect(screen.queryByText("Verify beneficiary")).not.toBeInTheDocument();
  });
  it("reports success only after Core confirms the decision", async () => {
    client.decideBeneficiary.mockResolvedValue({ state: "verified", alreadyApplied: false });
    render(<OaFinPay002ActionCenter companyId={company} sections={["beneficiaries"]} />);
    await open("Verify beneficiary");
    fill("Reason", "proof checked"); fill("Evidence reference", "ver-1");
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByTestId("governed-action-ok")).toHaveTextContent("Core confirmed the beneficiary as verified");
    expect(client.decideBeneficiary).toHaveBeenCalledWith(expect.objectContaining({ action: "verify", reason: "proof checked", eventKey: expect.stringMatching(/^[0-9a-f-]{36}$/) }));
  });
  it("shows a held action plainly and records nothing", async () => {
    client.decideBeneficiary.mockRejectedValue(new held.FinanceActionHeldError());
    render(<OaFinPay002ActionCenter companyId={company} sections={["beneficiaries"]} />);
    await open("Verify beneficiary");
    fill("Reason", "r"); fill("Evidence reference", "e");
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByTestId("governed-action-held")).toHaveTextContent("not enabled in this environment yet");
    expect(screen.queryByTestId("governed-action-ok")).not.toBeInTheDocument();
  });
  it("never claims success on an unconfirmed response and reuses the key for an identical retry", async () => {
    client.decideBeneficiary.mockRejectedValueOnce(new Error("network lost")).mockResolvedValueOnce({ state: "verified", alreadyApplied: false });
    render(<OaFinPay002ActionCenter companyId={company} sections={["beneficiaries"]} />);
    await open("Verify beneficiary");
    fill("Reason", "r"); fill("Evidence reference", "e");
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was recorded as done");
    expect(screen.queryByTestId("governed-action-ok")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(client.decideBeneficiary).toHaveBeenCalledTimes(2));
    const [first, second] = client.decideBeneficiary.mock.calls.map(c => c[0].eventKey);
    expect(second).toBe(first);
  });
  it("blocks submission until every required field is filled", async () => {
    render(<OaFinPay002ActionCenter companyId={company} sections={["beneficiaries"]} />);
    await open("Verify beneficiary");
    fill("Reason", "only a reason");
    expect(screen.getByRole("button", { name: "Verify" })).toBeDisabled();
  });
  it("posts a receipt in exact paise and reports the conserved outcome without any refund", async () => {
    client.postReceipt.mockResolvedValue({ receiptId: decl, amountMinor: 3500000, appliedMinor: 3000000, walletCreditMinor: 500000, allocations: [{ invoiceId: company, allocatedMinor: 3000000, basis: "fifo" }], alreadyApplied: false });
    render(<OaFinPay002ActionCenter companyId={company} sections={["receipts"]} />);
    await open("Post verified bank receipt");
    fill("Bank reference", "UTR123456"); fill("Amount", "35000.00"); fill("Received on", "2026-12-10"); fill("Proof reference", "proof"); fill("Verification evidence", "ver");
    fireEvent.click(screen.getByRole("button", { name: "Post receipt" }));
    expect(await screen.findByTestId("governed-action-ok")).toHaveTextContent(/₹30,000\.00 applied to 1 invoice.*₹5,000\.00 credited to wallet\. No refund was made/);
    expect(client.postReceipt).toHaveBeenCalledWith(expect.objectContaining({ companyId: company, amountMinor: 3500000, selectedInvoiceIds: [] }));
  });
  it("refreshes sibling sections and notifies the host after a confirmed receipt", async () => {
    client.postReceipt.mockResolvedValue({ receiptId: decl, amountMinor: 3500000, appliedMinor: 3500000, walletCreditMinor: 0, allocations: [{ invoiceId: company, allocatedMinor: 3500000, basis: "fifo" }], alreadyApplied: false });
    const onConfirmed = vi.fn();
    render(<OaFinPay002ActionCenter companyId={company} sections={["receipts", "credit"]} onConfirmed={onConfirmed} />);
    await open("Post verified bank receipt");
    await waitFor(() => { expect(client.getCreditExposure).toHaveBeenCalledTimes(1); });
    fill("Bank reference", "UTR123456"); fill("Amount", "35000.00"); fill("Received on", "2026-12-10"); fill("Proof reference", "proof"); fill("Verification evidence", "ver");
    fireEvent.click(screen.getByRole("button", { name: "Post receipt" }));
    await screen.findByTestId("governed-action-ok");
    await waitFor(() => { expect(client.getCreditExposure).toHaveBeenCalledTimes(2); });
    expect(onConfirmed).toHaveBeenCalledTimes(1);
  });
  it("rejects a malformed amount before any call", async () => {
    render(<OaFinPay002ActionCenter companyId={company} sections={["receipts"]} />);
    await open("Post verified bank receipt");
    fill("Bank reference", "UTR123456"); fill("Amount", "12.345"); fill("Received on", "2026-12-10"); fill("Proof reference", "p"); fill("Verification evidence", "v");
    fireEvent.click(screen.getByRole("button", { name: "Post receipt" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("valid rupee amount");
    expect(client.postReceipt).not.toHaveBeenCalled();
  });
});

describe("offline collections", () => {
  it("explains a statutory cash block and offers no further acceptance", async () => {
    client.listOfflineWorkflow.mockResolvedValue(offline("cash_exception", "branch_cash"));
    render(<OaFinPay002ActionCenter companyId={company} sections={["offline"]} />);
    expect(await screen.findByTestId("offline-state-note")).toHaveTextContent("The list does not expose its reason");
    expect(screen.queryByText("Verify and post cash")).not.toBeInTheDocument();
    expect(screen.getByText("Reject cash declaration")).toBeInTheDocument();
  });
  it("reports a blocked cash verification as not accepted", async () => {
    client.listOfflineWorkflow.mockResolvedValue(offline("declared", "branch_cash"));
    client.reviewCash.mockResolvedValue({ state: "cash_exception", blocked: true, receiptId: null });
    render(<OaFinPay002ActionCenter companyId={company} sections={["offline"]} />);
    await open("Verify and post cash");
    fill("Legal payer identity key", "payer-key-001"); fill("Linked event", "none"); fill("Verified bank deposit reference", "SLIP-DEP-0001"); fill("Reason", "slip matched"); fill("Evidence reference", "stmt");
    fireEvent.click(screen.getByRole("button", { name: "Verify and post" }));
    expect(client.reviewCash).toHaveBeenCalledWith(expect.objectContaining({ noEvent: true, eventRef: undefined, bankDepositReference: "SLIP-DEP-0001" }));
    expect(await screen.findByTestId("governed-action-warn")).toHaveTextContent("Not accepted: Core blocked this cash at the statutory limit");
    expect(screen.queryByTestId("governed-action-ok")).not.toBeInTheDocument();
  });
  it("shows a dishonour hold as unresolved and a completed reversal with its amounts", async () => {
    client.listOfflineWorkflow.mockResolvedValue(offline("realized"));
    client.dishonourCheque.mockResolvedValueOnce({ state: "dishonour_hold", holdReason: "WALLET_FUNDS_COMMITTED" });
    render(<OaFinPay002ActionCenter companyId={company} sections={["offline"]} />);
    await open("Record dishonour");
    fill("Reason", "bounced"); fill("Evidence reference", "memo");
    fireEvent.click(screen.getByRole("button", { name: "Record dishonour" }));
    expect(await screen.findByTestId("governed-action-warn")).toHaveTextContent("Held, nothing reversed (wallet funds already committed)");
  });
  it("describes a held dishonour and offers a retry", async () => {
    client.listOfflineWorkflow.mockResolvedValue(offline("dishonour_hold"));
    render(<OaFinPay002ActionCenter companyId={company} sections={["offline"]} />);
    expect(await screen.findByTestId("offline-state-note")).toHaveTextContent("nothing was reversed");
    expect(screen.getByText("Retry dishonour reversal")).toBeInTheDocument();
  });
  it("lets the declaring buyer's collector confirm their own custody only for in-hand cash or cheques", async () => {
    client.listOfflineWorkflow.mockResolvedValue(offline("declared", "branch_cash"));
    const { unmount } = render(<OaFinPay002ActionCenter companyId={company} sections={["offline"]} />);
    await screen.findByTestId("offline-row");
    expect(screen.queryByText(/confirm my custody/)).not.toBeInTheDocument();
    unmount();
    client.listOfflineWorkflow.mockResolvedValue(offline("declared", "in_hand_cash"));
    render(<OaFinPay002ActionCenter companyId={company} sections={["offline"]} />);
    expect(await screen.findByText(/confirm my custody/)).toBeInTheDocument();
  });
});

describe("credit exposure", () => {
  it("shows exposure facts and says plainly when the credit gate is not enforced", async () => {
    render(<OaFinPay002ActionCenter companyId={company} sections={["credit"]} />);
    expect(await screen.findByTestId("credit-exposure")).toHaveTextContent("Headroom ₹4,000.00");
    expect(screen.getByTestId("credit-gate-status")).toHaveTextContent("not enforced");
    expect(screen.getByTestId("credit-exposure")).toHaveTextContent("Overdue invoices 2");
  });
  it("says the gate is enforced when Core reports it", async () => {
    client.getCreditExposure.mockResolvedValue(exposure(true));
    render(<OaFinPay002ActionCenter companyId={company} sections={["credit"]} />);
    expect(await screen.findByTestId("credit-gate-status")).toHaveTextContent("is enforced");
  });
  it("shows an unconfirmed read as an error, not as zero exposure", async () => {
    client.getCreditExposure.mockRejectedValue(new Error("Core read unavailable"));
    render(<OaFinPay002ActionCenter companyId={company} sections={["credit"]} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Core read unavailable");
    expect(screen.queryByTestId("credit-exposure")).not.toBeInTheDocument();
  });
});

describe("company policy draft and sibling refresh", () => {
  const saved = (version: number, tier: "zero" | "general" = "general"): StagedPolicy => ({
    companyId: company, version, tier, productionWithoutAdvance: false, runtimeEffective: false,
    reason: null,
  });
  async function chooseCompany() {
    fireEvent.change(screen.getByLabelText("Inspect customer commercial policy"), { target: { value: company } });
    await screen.findByText(/Version 1 ·/);
  }
  async function postSiblingReceipt() {
    await open("Post verified bank receipt");
    fill("Bank reference", "UTR123456"); fill("Amount", "35000.00"); fill("Received on", "2026-12-10");
    fill("Proof reference", "proof"); fill("Verification evidence", "ver");
    fireEvent.click(screen.getByRole("button", { name: "Post receipt" }));
    await screen.findByTestId("governed-action-ok");
  }
  beforeEach(() => {
    mockAuth = { user: { id: "finance-user" }, role: "OWNER" };
    vi.mocked(getStagedPolicy).mockReset().mockResolvedValue(saved(1));
    vi.mocked(publishStagedPolicy).mockReset();
    vi.mocked(getRepaymentReview).mockClear();
    client.postReceipt.mockResolvedValue({ receiptId: decl, amountMinor: 3500000, appliedMinor: 3500000, walletCreditMinor: 0,
      allocations: [{ invoiceId: company, allocatedMinor: 3500000, basis: "fifo" }], alreadyApplied: false });
  });
  it("keeps the prepared draft and refreshes parent repayment and credit reads after a sibling confirmation", async () => {
    render(<StagedCommercialPolicyPanel companies={[{ id: company, name: "Company" }]} allowEdit showWallet actionSections={["receipts","credit"]} />);
    await chooseCompany();
    fireEvent.change(screen.getByLabelText("Advance tier"), { target: { value: "zero" } });
    fill("Approval reason", "prepared approval"); fill("Approval evidence reference", "approved-1");
    const initialRepaymentReads=vi.mocked(getRepaymentReview).mock.calls.length;
    await postSiblingReceipt();
    await waitFor(() => expect(getStagedPolicy).toHaveBeenCalledTimes(2));
    await screen.findByText(/Version 1 ·/);
    expect(screen.getByLabelText("Advance tier")).toHaveValue("zero");
    expect(screen.getByLabelText("Approval reason")).toHaveValue("prepared approval");
    expect(screen.getByLabelText("Approval evidence reference")).toHaveValue("approved-1");
    expect(vi.mocked(getRepaymentReview).mock.calls.length).toBeGreaterThan(initialRepaymentReads);
    expect(client.getCreditExposure.mock.calls.length).toBeGreaterThan(1);
  });
  it("blocks a stale prepared draft until explicitly discarded", async () => {
    render(<StagedCommercialPolicyPanel companies={[{ id: company, name: "Company" }]} allowEdit actionSections={["receipts"]} />);
    await chooseCompany();
    fireEvent.change(screen.getByLabelText("Advance tier"), { target: { value: "zero" } });
    fill("Approval reason", "prepared approval"); fill("Approval evidence reference", "approved-1");
    vi.mocked(getStagedPolicy).mockResolvedValue(saved(2));
    await postSiblingReceipt();
    expect(await screen.findByRole("alert")).toHaveTextContent("Core policy changed since this draft");
    expect(screen.getByRole("button", { name: "Record staged policy" })).toBeDisabled();
    expect(screen.getByLabelText("Advance tier")).toHaveValue("zero");
    fireEvent.click(screen.getByRole("button", { name: "Discard prepared draft" }));
    expect(screen.getByLabelText("Advance tier")).toHaveValue("general");
    expect(screen.getByLabelText("Approval reason")).toHaveValue("");
  });
  it("reports and reconciles a publication that completes after a sibling refresh", async () => {
    let complete: (version: number) => void = () => { throw new Error("publication not started"); };
    vi.mocked(publishStagedPolicy).mockImplementation(() => new Promise<number>(resolve => { complete=resolve; }));
    render(<StagedCommercialPolicyPanel companies={[{ id: company, name: "Company" }]} allowEdit actionSections={["receipts"]} />);
    await chooseCompany();
    fireEvent.change(screen.getByLabelText("Advance tier"), { target: { value: "zero" } });
    fill("Approval reason", "prepared approval"); fill("Approval evidence reference", "approved-1");
    fireEvent.click(screen.getByRole("button", { name: "Record staged policy" }));
    await waitFor(() => expect(publishStagedPolicy).toHaveBeenCalledTimes(1));
    await postSiblingReceipt();
    await waitFor(() => expect(getStagedPolicy).toHaveBeenCalledTimes(2));
    vi.mocked(getStagedPolicy).mockResolvedValue(saved(2,"zero"));
    await act(async () => { complete(2); });
    expect(await screen.findByText(/Staged policy version 2 recorded/)).toBeInTheDocument();
    await screen.findByText(/Version 2 ·/);
    expect(screen.getByLabelText("Approval reason")).toHaveValue("");
  });
  it("recovers a committed policy with the exact prior key after a lost response and refresh", async () => {
    vi.mocked(publishStagedPolicy).mockRejectedValueOnce(new Error("response lost")).mockResolvedValueOnce(2);
    render(<StagedCommercialPolicyPanel companies={[{id:company,name:"Company"}]} allowEdit />);
    await chooseCompany();
    fireEvent.change(screen.getByLabelText("Advance tier"), { target: { value: "zero" } });
    fill("Approval reason", "prepared approval"); fill("Approval evidence reference", "approved-1");
    fireEvent.click(screen.getByRole("button", { name: "Record staged policy" }));
    await screen.findByText(/Publication was not confirmed/);
    const original=vi.mocked(publishStagedPolicy).mock.calls[0][0];
    vi.mocked(getStagedPolicy).mockResolvedValue(saved(2,"zero"));
    fireEvent.click(screen.getByRole("button", { name: "Refresh Core facts" }));
    await screen.findByText(/Version 2 ·/);
    expect(screen.getByLabelText("Advance tier")).toBeDisabled();
    expect(screen.getByLabelText("Approval reason")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Recover previous publication" }));
    await screen.findByText(/Staged policy version 2 recorded/);
    expect(vi.mocked(publishStagedPolicy).mock.calls[1][0]).toEqual(original);
    await screen.findByText(/Version 2 ·/);
    expect(screen.getByLabelText("Approval reason")).toHaveValue("");
  });
  it("reloads the remounted original company when an earlier publication confirms", async () => {
    const second = "44444444-4444-4444-8444-444444444444";
    let versionA = 1;
    let complete: (version: number) => void = () => { throw new Error("publication not started"); };
    vi.mocked(getStagedPolicy).mockImplementation(async id => id === company ? saved(versionA, versionA === 1 ? "general" : "zero") : { ...saved(7), companyId: second });
    vi.mocked(publishStagedPolicy).mockImplementation(() => new Promise<number>(resolve => { complete=resolve; }));
    render(<StagedCommercialPolicyPanel companies={[{id:company,name:"Company A"},{id:second,name:"Company B"}]} allowEdit />);
    await chooseCompany();
    fireEvent.change(screen.getByLabelText("Advance tier"), { target: { value: "zero" } });
    fill("Approval reason", "prepared approval"); fill("Approval evidence reference", "approved-1");
    fireEvent.click(screen.getByRole("button", { name: "Record staged policy" }));
    await waitFor(() => expect(publishStagedPolicy).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Inspect customer commercial policy"), { target: { value: second } });
    await screen.findByText(/Version 7 ·/);
    await chooseCompany();
    versionA=2;
    await act(async () => { complete(2); });
    await screen.findByText(/Version 2 ·/);
    expect(screen.getByLabelText("Advance tier")).toHaveValue("zero");
  });
  it("does not refresh or display another company's publication outcome", async () => {
    const second = "44444444-4444-4444-8444-444444444444";
    let versionA = 1;
    let complete: (version: number) => void = () => { throw new Error("publication not started"); };
    vi.mocked(getStagedPolicy).mockImplementation(async id => id === company ? saved(versionA) : { ...saved(7), companyId: second });
    vi.mocked(publishStagedPolicy).mockImplementation(() => new Promise<number>(resolve => { complete=resolve; }));
    render(<StagedCommercialPolicyPanel companies={[{id:company,name:"Company A"},{id:second,name:"Company B"}]} allowEdit />);
    await chooseCompany();
    fill("Approval reason", "prepared approval"); fill("Approval evidence reference", "approved-1");
    fireEvent.click(screen.getByRole("button", { name: "Record staged policy" }));
    await waitFor(() => expect(publishStagedPolicy).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Inspect customer commercial policy"), { target: { value: second } });
    await screen.findByText(/Version 7 ·/);
    const otherReads=vi.mocked(getStagedPolicy).mock.calls.filter(([id])=>id===second).length;
    versionA=2;
    await act(async () => { complete(2); });
    expect(screen.getByText(/Version 7 ·/)).toBeInTheDocument();
    expect(screen.queryByText(/Staged policy version 2 recorded/)).not.toBeInTheDocument();
    expect(vi.mocked(getStagedPolicy).mock.calls.filter(([id])=>id===second)).toHaveLength(otherReads);
    fireEvent.change(screen.getByLabelText("Inspect customer commercial policy"), { target: { value: company } });
    await screen.findByText(/Version 2 ·/);
  });
});

describe("Wave 1 Finance wiring", () => {
  it.each([
    ["OFFLINE_COLLECTION_DATE_VERIFICATION_REQUIRED", "collection date requires verification"],
    ["OFFLINE_COLLECTION_EVENT_DETERMINATION_REQUIRED", "event determination is incomplete"],
    [null, "blocked this cash at the statutory limit"],
    ["UNKNOWN_CORE_CASH_EXCEPTION", "unrecognized cash exception"],
  ])("reports the actual cash exception %s", async (holdReason, message) => {
    client.listOfflineWorkflow.mockResolvedValue(offline("declared", "branch_cash"));
    client.reviewCash.mockResolvedValue({ state: "cash_exception", blocked: true, holdReason, receiptId: null });
    render(<OaFinPay002ActionCenter companyId={company} sections={["offline"]} />);
    await open("Verify and post cash");
    fill("Legal payer", "payer-001"); fill("Linked event", "NONE"); fill("Verified bank deposit", "DEPOSIT-001"); fill("Reason", "checked"); fill("Evidence reference", "ev");
    fireEvent.click(screen.getByRole("button", { name: "Verify and post" }));
    expect(await screen.findByTestId("governed-action-warn")).toHaveTextContent(message);
    expect(screen.queryByTestId("governed-action-ok")).not.toBeInTheDocument();
  });
  it("requires confirmation and verified workflow readback for dishonour reconciliation", async () => {
    const heldRow = { ...offline("dishonour_hold")[0], receiptId: company };
    client.listOfflineWorkflow.mockResolvedValueOnce([heldRow]).mockResolvedValue([{ ...heldRow, state: "dishonoured" }]);
    client.reconcileDishonourHold.mockResolvedValue({ declarationId: decl, receiptId: company, recoveredMinor: 60000, alreadyApplied: false });
    render(<OaFinPay002ActionCenter companyId={company} sections={["offline"]} />);
    await open("Reconcile dishonour with replacement funds");
    fill("Replacement bank", "BANK-NEW-001"); fill("Replacement amount", "600"); fill("Replacement received", "2026-12-11");
    fill("Reason", "replacement"); fill("Evidence reference", "statement");
    const button = screen.getByRole("button", { name: "Reconcile dishonour" });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /independently verified the full replacement/ }));
    fireEvent.click(button);
    expect(await screen.findByTestId("governed-action-ok")).toHaveTextContent("read back the dishonoured workflow");
    expect(client.reconcileDishonourHold).toHaveBeenCalledWith(expect.objectContaining({ declarationId: decl, receiptId: company, amountMinor: 60000, expectedMinor: 60000 }));
  });
  it("does not confirm recovery when workflow readback is missing and retains the identical retry key", async () => {
    const heldRow = { ...offline("dishonour_hold")[0], receiptId: company };
    client.listOfflineWorkflow.mockResolvedValueOnce([heldRow]).mockResolvedValueOnce([]).mockResolvedValue([{ ...heldRow, state: "dishonoured" }]);
    client.reconcileDishonourHold.mockResolvedValue({ declarationId: decl, receiptId: company, recoveredMinor: 60000, alreadyApplied: true });
    render(<OaFinPay002ActionCenter companyId={company} sections={["offline"]} />);
    await open("Reconcile dishonour with replacement funds");
    fill("Replacement bank", "BANK-NEW-001"); fill("Replacement amount", "600"); fill("Replacement received", "2026-12-11");
    fill("Reason", "replacement"); fill("Evidence reference", "statement");
    fireEvent.click(screen.getByRole("checkbox", { name: /independently verified the full replacement/ }));
    fireEvent.click(screen.getByRole("button", { name: "Reconcile dishonour" }));
    expect(await screen.findByTestId("governed-action-error")).toHaveTextContent("workflow readback is not confirmed");
    expect(screen.queryByTestId("governed-action-ok")).not.toBeInTheDocument();
    const key = client.reconcileDishonourHold.mock.calls[0][0].eventKey;
    fireEvent.click(screen.getByRole("button", { name: "Reconcile dishonour" }));
    expect(await screen.findByTestId("governed-action-ok")).toHaveTextContent("read back the dishonoured workflow");
    expect(client.reconcileDishonourHold.mock.calls[1][0].eventKey).toBe(key);
  });
  it("proposes only a known company invoice after confirmation, without claiming sanction", async () => {
    const invoice = { invoiceId: decl, orderId: company, invoiceNumber: "INV-1", currency: "INR", grossMinor: 100000, cashMinor: 0, walletMinor: 0, creditMinor: 0, unpaidMinor: 100000, adjustmentCount: 0, ambiguous: false, dueDateConfirmed: false, dueDate: null };
    vi.mocked(getRepaymentReview).mockResolvedValueOnce({ rows: [invoice], truncated: false });
    client.proposeFinalInvoiceCreditTerm.mockResolvedValue({ proposalId: company });
    render(<OaFinPay002ActionCenter companyId={company} sections={["credit"]} />);
    await open("Propose credit term — INV-1");
    fill("Proposed credit days", "30"); fill("Reason", "verified terms"); fill("Evidence reference", "terms-evidence");
    expect(screen.getByRole("button", { name: "Record proposal" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /this is a proposal only/ }));
    fireEvent.click(screen.getByRole("button", { name: "Record proposal" }));
    expect(await screen.findByTestId("governed-action-warn")).toHaveTextContent("no credit sanction or clearance confirmed");
    expect(client.proposeFinalInvoiceCreditTerm).toHaveBeenCalledWith(expect.objectContaining({ finalInvoiceId: decl, creditDays: 30, requestKey: expect.any(String) }));
    expect(screen.queryByTestId("governed-action-ok")).not.toBeInTheDocument();
  });
  it("holds credit approval without a trusted maker/checker read model and never calls approval by typed ID", async () => {
    mockAuth = { user: { id: "manager" }, role: "OWNER" };
    render(<OaFinPay002ActionCenter companyId={company} sections={["credit"]} />);
    expect(await screen.findByTestId("credit-term-approval-held")).toHaveTextContent("No manual proposal-ID approval");
    expect(screen.queryByRole("button", { name: "Approve credit term" })).not.toBeInTheDocument();
  });
});
