import { supabase } from "@/integrations/supabase/client";

export type AdvanceTier = "zero" | "general" | "priority";
export type RpcClient = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{data:unknown;error:{message:string;code?:string}|null}> };
const client = supabase as unknown as RpcClient;
export type StagedPolicy = {companyId:string;version:number;tier:AdvanceTier;productionWithoutAdvance:boolean;runtimeEffective:false;reason:string|null};
export type WithdrawalRow = {requestId:string;amountMinor:number;status:string;requestedAt:string;destinationReference:string;beneficiaryId:string;beneficiaryProofReference:string|null};
export const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const isTier = (v:unknown): v is AdvanceTier => v === "zero" || v === "general" || v === "priority";
export function minor(v:unknown):number {
  const n=typeof v==="string" && /^\d+$/.test(v)?Number(v):v;
  if(typeof n!=="number" || !Number.isSafeInteger(n) || n<0) throw new Error("Invalid Core minor-unit amount");
  return n;
}
export function object(v:unknown):Record<string,unknown>{
  if(!v || typeof v!=="object" || Array.isArray(v)) throw new Error("Invalid Core finance response");
  return v as Record<string,unknown>;
}
/** Raised when Core has not granted EXECUTE on a governed mutation in this environment (activation is a separate review). */
export class FinanceActionHeldError extends Error {
  readonly held = true as const;
  constructor(readonly rpcName: string) { super("This action is not enabled in this environment yet. Core has not granted execution of this governed action."); this.name = "FinanceActionHeldError"; }
}
export async function call(rpc:RpcClient,name:string,args:Record<string,unknown>){
  const {data,error}=await rpc.rpc(name,args);
  if(error){
    if(error.code==="PGRST202"||error.code==="42883")throw new Error("OA-FIN-PAY-002 is not deployed in this environment.");
    // A revoked function surfaces as a bare 'permission denied for function'; Core's own role refusals carry their own codes.
    if(error.code==="42501"&&/permission denied for function/i.test(error.message))throw new FinanceActionHeldError(name);
    throw new Error(error.message);
  }
  return data;
}
export function parseStagedPolicy(value:unknown,companyId:string):StagedPolicy{
  const row=object(value);
  if(!uuid(companyId)||row.contract!=="OA-FIN-PAY-002"||row.company_id!==companyId||!isTier(row.advance_tier)
    ||typeof row.production_without_advance!=="boolean"||row.transfer_window_seconds!==86400||row.runtime_effective!==false
    ||(row.advance_tier==="priority"&&row.production_without_advance)
    ||(row.reason!==null&&typeof row.reason!=="string")) throw new Error("Invalid or unsupported staged commercial policy");
  return {companyId,version:minor(row.version),tier:row.advance_tier,productionWithoutAdvance:row.production_without_advance,
    runtimeEffective:false,reason:typeof row.reason === "string" ? row.reason : null};
}
export async function getStagedPolicy(companyId:string,rpc:RpcClient=client){
  if(!uuid(companyId)) throw new Error("Valid company required");
  return parseStagedPolicy(await call(rpc,"get_company_commercial_policy_v1",{p_company_id:companyId}),companyId);
}
export async function publishStagedPolicy(input:{companyId:string;expectedVersion:number;tier:AdvanceTier;productionWithoutAdvance:boolean;reason:string;evidenceReference:string;idempotencyKey:string},rpc:RpcClient=client){
  if(!uuid(input.companyId)||!isTier(input.tier)||!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<0
    ||(input.tier==="priority"&&input.productionWithoutAdvance)
    ||!input.reason.trim()||input.reason.length>512||!input.evidenceReference.trim()||input.evidenceReference.length>256
    ||!/^[A-Za-z0-9._-]{16,128}$/.test(input.idempotencyKey)) throw new Error("Complete governed policy evidence required");
  const version=minor(await call(rpc,"publish_company_commercial_policy_v1",{
    p_company_id:input.companyId,p_expected_version:input.expectedVersion,p_tier:input.tier,
    p_production_without_advance:input.productionWithoutAdvance,p_reason:input.reason.trim(),
    p_evidence_reference:input.evidenceReference.trim(),p_idempotency_key:input.idempotencyKey
  }));
  if(version!==input.expectedVersion+1) throw new Error("Core policy version not confirmed");
  return version;
}
export async function listWalletWithdrawals(companyId:string,rpc:RpcClient=client):Promise<WithdrawalRow[]>{
  if(!uuid(companyId)) throw new Error("Valid company required");
  const data=await call(rpc,"list_wallet_withdrawals_finance_v2",{p_company_id:companyId});
  if(!Array.isArray(data)) throw new Error("Invalid wallet withdrawal queue");
  const ids=new Set<string>();
  return data.map(value=>{
    const row=object(value);
    if(!uuid(row.request_id)||ids.has(row.request_id)||typeof row.status!=="string"
      ||!["requested","rejected","reserved","payout_pending","paid","payout_failed","cancelled"].includes(row.status)
      ||typeof row.requested_at!=="string"||!Number.isFinite(Date.parse(row.requested_at))
      ||typeof row.destination_reference!=="string"||!uuid(row.beneficiary_id)
      ||!(row.beneficiary_proof_reference===null||typeof row.beneficiary_proof_reference==="string")) throw new Error("Invalid withdrawal record");
    ids.add(row.request_id);
    const amountMinor=minor(row.amount_minor);
    if(amountMinor<=0) throw new Error("Invalid withdrawal amount");
    return {requestId:row.request_id,amountMinor,status:row.status,requestedAt:row.requested_at,destinationReference:row.destination_reference,beneficiaryId:row.beneficiary_id,beneficiaryProofReference:typeof row.beneficiary_proof_reference==="string"?row.beneficiary_proof_reference:null};
  });
}

export type AcceptedOrderPolicy = {orderId:string;companyId:string;available:false} |
  {orderId:string;companyId:string;available:true;version:number;tier:AdvanceTier;orderMinor:number;advanceMinor:number;productionWithoutAdvance:boolean;acceptedAt:string;transferExpiresAt:string;transferWindowState:"open"|"refresh_required"};
function dateTime(value:unknown):string {
  if(typeof value!=="string" || !Number.isFinite(Date.parse(value))) throw new Error("Invalid Core timestamp");
  return value;
}
export function parseAcceptedOrderPolicy(value:unknown,orderId:string,companyId:string):AcceptedOrderPolicy {
  const row=object(value);
  if(!uuid(orderId)||!uuid(companyId)||row.contract!=="OA-FIN-PAY-002"||row.order_id!==orderId||row.company_id!==companyId) throw new Error("Accepted policy scope mismatch");
  if(row.available===false)return {orderId,companyId,available:false};
  if(row.available!==true||!isTier(row.advance_tier)||row.provider_required!==false||row.transfer_window_seconds!==86400
    ||typeof row.production_without_advance!=="boolean"||!["open","refresh_required"].includes(String(row.transfer_window_state)))throw new Error("Invalid accepted policy");
  const orderMinor=minor(row.order_value_minor),advanceMinor=minor(row.advance_required_minor);
  const acceptedAt=dateTime(row.accepted_at),transferExpiresAt=dateTime(row.transfer_expires_at);
  if(orderMinor<=0||advanceMinor>orderMinor||Date.parse(transferExpiresAt)-Date.parse(acceptedAt)!==86400000
    ||(row.advance_tier==="zero"&&advanceMinor!==0)||(row.advance_tier==="priority"&&(advanceMinor!==orderMinor||row.production_without_advance)))throw new Error("Invalid accepted policy amounts or window");
  return {orderId,companyId,available:true,version:minor(row.version),tier:row.advance_tier,orderMinor,advanceMinor,
    productionWithoutAdvance:row.production_without_advance,acceptedAt,transferExpiresAt,
    transferWindowState:row.transfer_window_state==="open"?"open":"refresh_required"};
}
export async function getAcceptedOrderPolicy(orderId:string,companyId:string,rpc:RpcClient=client){
  if(!uuid(orderId)||!uuid(companyId))throw new Error("Valid order and company required");
  return parseAcceptedOrderPolicy(await call(rpc,"get_accepted_order_payment_policy_v1",{p_order_id:orderId}),orderId,companyId);
}
export type OfflineDeclaration = {id:string;orderId:string;mode:string;amountMinor:number;currency:string;reference:string;occurredAt:string;state:string};
export async function listOfflineDeclarations(companyId:string,rpc:RpcClient=client):Promise<OfflineDeclaration[]> {
  if(!uuid(companyId))throw new Error("Valid company required");
  const data=await call(rpc,"list_offline_collection_finance_v1",{p_company_id:companyId});
  if(!Array.isArray(data))throw new Error("Invalid offline evidence queue");
  const ids=new Set<string>();
  return data.map(value=>{
    const row=object(value);
    if(row.company_id!==companyId||!uuid(row.declaration_id)||!uuid(row.order_id)||ids.has(row.declaration_id)
      ||typeof row.mode!=="string"||!["bank_transfer","export_swift","branch_cash","in_hand_cash","cheque_dd"].includes(row.mode)
      ||typeof row.currency!=="string"||!/^[A-Z]{3}$/.test(row.currency)||typeof row.declared_reference!=="string"
      ||typeof row.review_state!=="string"||!["cash_threshold_exception","cash_aggregate_screening_required","realization_required","bank_match_required"].includes(row.review_state)
      ||row.cash_authorization_ready!==false)throw new Error("Invalid offline declaration");
    const amountMinor=minor(row.amount_minor);
    if(amountMinor<=0)throw new Error("Invalid declared amount");
    ids.add(row.declaration_id);
    return {id:row.declaration_id,orderId:row.order_id,mode:row.mode,amountMinor,currency:row.currency,
      reference:row.declared_reference,occurredAt:dateTime(row.declared_occurred_at),state:row.review_state};
  });
}
export type RepaymentRow={invoiceId:string;orderId:string;invoiceNumber:string;currency:string;grossMinor:number;cashMinor:number;walletMinor:number;creditMinor:number;unpaidMinor:number;adjustmentCount:number;ambiguous:boolean;dueDateConfirmed:boolean;dueDate:string|null};
export async function getRepaymentReview(companyId:string,rpc:RpcClient=client):Promise<{rows:RepaymentRow[];truncated:boolean}>{
  if(!uuid(companyId))throw new Error("Valid company required");
  const data=object(await call(rpc,"get_company_repayment_review_v1",{p_company_id:companyId}));
  if(data.contract!=="OA-FIN-PAY-002"||data.company_id!==companyId||data.credit_is_repayment!==false
    ||data.review_only!==true||data.auto_credit_authorization_ready!==false||typeof data.truncated!=="boolean"||!Array.isArray(data.rows))throw new Error("Invalid repayment review");
  const ids=new Set<string>();
  const rows=data.rows.map(value=>{
    const row=object(value);
    if(!uuid(row.invoice_id)||!uuid(row.order_id)||ids.has(row.invoice_id)||typeof row.invoice_number!=="string"
      ||typeof row.currency!=="string"||!/^[A-Z]{3}$/.test(row.currency)||typeof row.ambiguous_invoice_binding!=="boolean"
      ||typeof row.due_date_confirmed!=="boolean"||(row.due_date!==undefined&&row.due_date!==null&&(typeof row.due_date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(row.due_date)))
      ||(row.due_date_confirmed===false&&row.due_date!=null))throw new Error("Invalid repayment row");
    ids.add(row.invoice_id);
    const grossMinor=minor(row.gross_minor),cashMinor=minor(row.cash_verified_minor),walletMinor=minor(row.wallet_applied_minor);
    const unpaidMinor=minor(row.unpaid_before_adjustments_minor);
    if(BigInt(unpaidMinor)!==(BigInt(grossMinor)>BigInt(cashMinor)+BigInt(walletMinor)?BigInt(grossMinor)-BigInt(cashMinor)-BigInt(walletMinor):0n))throw new Error("Repayment facts do not reconcile");
    return {invoiceId:row.invoice_id,orderId:row.order_id,invoiceNumber:row.invoice_number,currency:row.currency,
      grossMinor,cashMinor,walletMinor,creditMinor:minor(row.approved_credit_minor),unpaidMinor,
      adjustmentCount:minor(row.adjustment_count),ambiguous:row.ambiguous_invoice_binding,
      dueDateConfirmed:row.due_date_confirmed,dueDate:typeof row.due_date==="string"?row.due_date:null};
  });
  return {rows,truncated:data.truncated};
}
