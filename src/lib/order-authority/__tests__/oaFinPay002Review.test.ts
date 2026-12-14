import { describe, expect, it } from "vitest";
import { readReceiptReviewFacts, receiptReviewActions } from "../oaFinPay002Review";
const scope={companyId:"11111111-1111-4111-8111-111111111111",receiptId:"22222222-2222-4222-8222-222222222222"};
const row={contract:"OA-FIN-PAY-002",currency:"INR",company_id:scope.companyId,receipt_id:scope.receiptId,mode:"cheque_dd",state:"bank_matched",amount_minor:100000,bank_matched:true,staff_custody_confirmed:false,cash_aggregate_eligible:false,finance_authorized:true,evidence_available:true,requires_reversal:false};
const actions=(patch:Record<string,unknown>)=>receiptReviewActions(readReceiptReviewFacts({...row,...patch},scope));
describe("OA-FIN-PAY-002 receipt review boundary",()=>{
  it("does not treat declaration, uncleared cheque, missing bank evidence or missing role as verification",()=>{
    expect(actions({}).verify).toBe(true);
    for(const patch of [{state:"declared"},{state:"awaiting_clearance"},{bank_matched:false},{finance_authorized:false},{evidence_available:false},{company_id:scope.receiptId}]) expect(actions(patch).verify).toBe(false);
  });
  it("requires staff custody and aggregate cash eligibility; blocks exact threshold",()=>{
    const cash={mode:"in_hand_cash",state:"handed_over",staff_custody_confirmed:true,cash_aggregate_eligible:true};
    expect(actions(cash).verify).toBe(true);
    expect(actions({...cash,staff_custody_confirmed:false}).verify).toBe(false);
    expect(actions({...cash,cash_aggregate_eligible:false}).verify).toBe(false);
    expect(actions({...cash,amount_minor:20000000}).verify).toBe(false);
  });
  it("exposes governed reversal review, not auto reversal or clearance",()=>{
    expect(actions({state:"dishonoured",requires_reversal:true})).toEqual({verify:false,reviewReversal:true});
    expect(actions({state:"dishonoured",requires_reversal:true,bank_matched:false}).reviewReversal).toBe(false);
  });
});
