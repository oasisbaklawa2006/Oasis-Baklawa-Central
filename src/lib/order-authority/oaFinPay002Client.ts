import { supabase } from "@/integrations/supabase/client";

export type AdvanceTier = "zero" | "general" | "priority";
type RpcClient = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{data:unknown;error:{message:string;code?:string}|null}> };
const client = supabase as unknown as RpcClient;
export type StagedPolicy = {companyId:string;version:number;tier:AdvanceTier;productionWithoutAdvance:boolean;runtimeEffective:false;reason:string|null};
export type WithdrawalRow = {requestId:string;amountMinor:number;status:string;requestedAt:string;destinationReference:string};
const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const isTier = (v:unknown): v is AdvanceTier => v === "zero" || v === "general" || v === "priority";
function minor(v:unknown):number {
  const n=typeof v==="string" && /^\d+$/.test(v)?Number(v):v;
  if(typeof n!=="number" || !Number.isSafeInteger(n) || n<0) throw new Error("Invalid Core minor-unit amount");
  return n;
}
function object(v:unknown):Record<string,unknown>{
  if(!v || typeof v!=="object" || Array.isArray(v)) throw new Error("Invalid Core finance response");
  return v as Record<string,unknown>;
}
async function call(rpc:RpcClient,name:string,args:Record<string,unknown>){
  const {data,error}=await rpc.rpc(name,args);
  if(error) throw new Error(error.code==="PGRST202"||error.code==="42883"?"OA-FIN-PAY-002 is not deployed in this environment.":error.message);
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
  const data=await call(rpc,"list_wallet_withdrawals_finance_v1",{p_company_id:companyId});
  if(!Array.isArray(data)) throw new Error("Invalid wallet withdrawal queue");
  const ids=new Set<string>();
  return data.map(value=>{
    const row=object(value);
    if(!uuid(row.request_id)||ids.has(row.request_id)||typeof row.status!=="string"
      ||!["requested","rejected","reserved","payout_pending","paid","payout_failed"].includes(row.status)
      ||typeof row.requested_at!=="string"||!Number.isFinite(Date.parse(row.requested_at))
      ||typeof row.destination_reference!=="string") throw new Error("Invalid withdrawal record");
    ids.add(row.request_id);
    const amountMinor=minor(row.amount_minor);
    if(amountMinor<=0) throw new Error("Invalid withdrawal amount");
    return {requestId:row.request_id,amountMinor,status:row.status,requestedAt:row.requested_at,destinationReference:row.destination_reference};
  });
}
