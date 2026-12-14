import { describe,expect,it,vi } from "vitest";
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
import { parseStagedPolicy,getStagedPolicy,publishStagedPolicy,listWalletWithdrawals,parseAcceptedOrderPolicy,listOfflineDeclarations,getRepaymentReview } from "../oaFinPay002Client";
const company="11111111-1111-4111-8111-111111111111";
const row={contract:"OA-FIN-PAY-002",company_id:company,version:1,advance_tier:"general",production_without_advance:false,transfer_window_seconds:86400,runtime_effective:false,reason:"approved"};
describe("OA-FIN-PAY-002 governed staged client",()=>{
  it("binds company scope, exact transfer window and inactive policy status",()=>{
    expect(parseStagedPolicy(row,company).version).toBe(1);
    for(const patch of [{company_id:"22222222-2222-4222-8222-222222222222"},{runtime_effective:true},{transfer_window_seconds:1800},{advance_tier:"priority",production_without_advance:true}]){
      expect(()=>parseStagedPolicy({...row,...patch},company)).toThrow();
    }
  });
  it("does not invent success for a missing RPC",async()=>{
    const rpc={rpc:vi.fn().mockResolvedValue({data:null,error:{code:"PGRST202",message:"missing"}})};
    await expect(getStagedPolicy(company,rpc)).rejects.toThrow("not deployed");
  });
  it("publishes through exact governed RPC and verifies resulting version",async()=>{
    const rpc={rpc:vi.fn().mockResolvedValue({data:2,error:null})};
    const input={companyId:company,expectedVersion:1,tier:"zero" as const,productionWithoutAdvance:true,reason:"Approved",evidenceReference:"reference",idempotencyKey:"stable-request-123"};
    await expect(publishStagedPolicy(input,rpc)).resolves.toBe(2);
    expect(rpc.rpc).toHaveBeenCalledWith("publish_company_commercial_policy_v1",expect.objectContaining({p_company_id:company,p_expected_version:1,p_tier:"zero"}));
    rpc.rpc.mockResolvedValue({data:1,error:null});
    await expect(publishStagedPolicy(input,rpc)).rejects.toThrow("not confirmed");
  });
  it("keeps unknown wallet list distinct from confirmed empty",async()=>{
    const rpc={rpc:vi.fn().mockResolvedValue({data:null,error:null})};
    await expect(listWalletWithdrawals(company,rpc)).rejects.toThrow();
    rpc.rpc.mockResolvedValue({data:[],error:null});
    await expect(listWalletWithdrawals(company,rpc)).resolves.toEqual([]);
  });
  it("reads the versioned Finance queue and keeps the exact beneficiary and proof",async()=>{
    const request="55555555-5555-4555-8555-555555555555",beneficiary="66666666-6666-4666-8666-666666666666";
    const base={request_id:request,amount_minor:20000,status:"cancelled",requested_at:"2026-12-10T10:00:00Z",destination_reference:"Holder / Bank / ****1234",beneficiary_id:beneficiary,beneficiary_proof_reference:"proof-1"};
    const rpc={rpc:vi.fn().mockResolvedValue({data:[base],error:null})};
    await expect(listWalletWithdrawals(company,rpc)).resolves.toEqual([{requestId:request,amountMinor:20000,status:"cancelled",requestedAt:"2026-12-10T10:00:00Z",destinationReference:"Holder / Bank / ****1234",beneficiaryId:beneficiary,beneficiaryProofReference:"proof-1"}]);
    expect(rpc.rpc).toHaveBeenCalledWith("list_wallet_withdrawals_finance_v2",{p_company_id:company});
    rpc.rpc.mockResolvedValue({data:[{...base,beneficiary_id:null}],error:null});
    await expect(listWalletWithdrawals(company,rpc)).rejects.toThrow("Invalid withdrawal record");
    rpc.rpc.mockResolvedValue({data:[{...base,beneficiary_proof_reference:null}],error:null});
    await expect(listWalletWithdrawals(company,rpc)).resolves.toHaveLength(1);
  });
});

describe("OA-FIN-PAY-002 accepted terms and review contracts",()=>{
  const order="33333333-3333-4333-8333-333333333333";
  const invoice="44444444-4444-4444-8444-444444444444";
  const accepted={contract:"OA-FIN-PAY-002",order_id:order,company_id:company,available:true,version:2,advance_tier:"zero",production_without_advance:true,order_value_minor:900000,advance_required_minor:0,transfer_window_seconds:86400,provider_required:false,accepted_at:"2026-12-10T10:00:00Z",transfer_expires_at:"2026-12-11T10:00:00Z",transfer_window_state:"open"};
  it("validates zero advance, company binding and 24h accepted-order window",()=>{
    expect(parseAcceptedOrderPolicy(accepted,order,company).available).toBe(true);
    expect(()=>parseAcceptedOrderPolicy({...accepted,company_id:order},order,company)).toThrow();
    expect(()=>parseAcceptedOrderPolicy({...accepted,advance_required_minor:1},order,company)).toThrow();
    expect(()=>parseAcceptedOrderPolicy({...accepted,transfer_expires_at:"2026-12-10T10:30:00Z"},order,company)).toThrow();
  });
  it("denies an untrusted cash authorization and foreign evidence",async()=>{
    const row={declaration_id:invoice,company_id:company,order_id:order,mode:"branch_cash",amount_minor:19999999,currency:"INR",declared_reference:"slip",declared_occurred_at:accepted.accepted_at,review_state:"cash_aggregate_screening_required",cash_authorization_ready:false};
    const rpc={rpc:vi.fn().mockResolvedValue({data:[row],error:null})};
    await expect(listOfflineDeclarations(company,rpc)).resolves.toHaveLength(1);
    rpc.rpc.mockResolvedValue({data:[{...row,cash_authorization_ready:true}],error:null});
    await expect(listOfflineDeclarations(company,rpc)).rejects.toThrow();
    rpc.rpc.mockResolvedValue({data:[{...row,company_id:order}],error:null});
    await expect(listOfflineDeclarations(company,rpc)).rejects.toThrow();
  });
  it("never counts credit coverage as repayment or clearance",async()=>{
    const line={invoice_id:invoice,order_id:order,invoice_number:"INV-1",currency:"INR",gross_minor:100000,cash_verified_minor:10000,wallet_applied_minor:5000,approved_credit_minor:85000,unpaid_before_adjustments_minor:85000,adjustment_count:0,ambiguous_invoice_binding:false,due_date_confirmed:false};
    const row={contract:"OA-FIN-PAY-002",company_id:company,credit_is_repayment:false,review_only:true,auto_credit_authorization_ready:false,truncated:false,rows:[line]};
    const rpc={rpc:vi.fn().mockResolvedValue({data:row,error:null})};
    await expect(getRepaymentReview(company,rpc)).resolves.toMatchObject({rows:[{unpaidMinor:85000,creditMinor:85000}]});
    rpc.rpc.mockResolvedValue({data:{...row,rows:[{...line,unpaid_before_adjustments_minor:0}]},error:null});
    await expect(getRepaymentReview(company,rpc)).rejects.toThrow("do not reconcile");
  });
});
