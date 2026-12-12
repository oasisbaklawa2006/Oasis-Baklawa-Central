import { useCallback,useEffect,useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { normalizeRole } from "@/lib/auth-routing";
import { getAcceptedOrderPolicy,listOfflineDeclarations,getRepaymentReview,type AcceptedOrderPolicy,type OfflineDeclaration,type RepaymentRow } from "@/lib/order-authority/oaFinPay002Client";

type Result<T>={state:"loading"}|{state:"failed";message:string}|{state:"ready";value:T};
function useRead<T>(key:string,load:()=>Promise<T>):Result<T>{
  const [result,setResult]=useState<{key:string;data:Result<T>}>({key,data:{state:"loading"}});
  useEffect(()=>{
    let current=true;
    setResult({key,data:{state:"loading"}});
    void load().then(value=>{if(current)setResult({key,data:{state:"ready",value}});})
      .catch(error=>{if(current)setResult({key,data:{state:"failed",message:error instanceof Error?error.message:"Core read unavailable"}});});
    return ()=>{current=false;};
  },[key,load]);
  return result.key===key?result.data:{state:"loading"};
}
function money(minor:number,currency:string){
  // Core reports currency and minor units. Do not assume FX conversion.
  return currency==="INR"?new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:2,maximumFractionDigits:2}).format(minor/100):`${currency} ${minor.toLocaleString("en-IN")} minor units`;
}
function ReadStatus<T>({result}:{result:Result<T>}){
  if(result.state==="loading")return <p role="status" className="text-xs text-muted-foreground">Loading Core facts…</p>;
  if(result.state==="failed")return <p role="alert" className="text-sm text-destructive">{result.message}</p>;
  return null;
}
function AcceptedPolicyDetail({orderId,companyId,actorKey}:{orderId:string;companyId:string;actorKey:string}){
  const [refresh,setRefresh]=useState(0);
  const load=useCallback(()=>getAcceptedOrderPolicy(orderId,companyId),[orderId,companyId]);
  const result=useRead<AcceptedOrderPolicy>(`${actorKey}:${companyId}:${orderId}:${refresh}`,load);
  return <section className="rounded-md border bg-card p-3 space-y-2" data-testid="oa-fin-pay-002-accepted-policy">
    <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Accepted payment policy</h3>
      <button type="button" className="text-xs underline" onClick={()=>{setRefresh(n=>n+1);}}>Refresh</button></div>
    <ReadStatus result={result}/>
    {result.state==="ready"&&(result.value.available?<div className="text-sm space-y-1">
      <p>Policy version {result.value.version} · {result.value.tier} · Advance {money(result.value.advanceMinor,"INR")}</p>
      <p>Transfer window: {result.value.transferWindowState==="open"?"Open at last refresh":"Refresh payment instructions"} · {new Date(result.value.transferExpiresAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</p>
      <p>Approved production without advance: {result.value.productionWithoutAdvance?"Yes":"No"}</p>
      <p className="text-xs text-muted-foreground">Frozen commercial facts only. Finance and dispatch clearance still required.</p>
    </div>:<p className="text-sm text-muted-foreground">No OA-FIN-PAY-002 terms are frozen for this order. Existing commercial authority applies.</p>)}
  </section>;
}
const FINANCE_ROLES=new Set(["FINANCE_HEAD","FINANCE_EXEC","OWNER","ADMIN","SUPER_ADMIN"]);
export function AcceptedOrderPolicyPanel({orderId,companyId}:{orderId:string;companyId:string|null|undefined}){
  const {user,role}=useAuth();
  if(!user||!companyId||!FINANCE_ROLES.has(normalizeRole(role)??""))return null;
  return <AcceptedPolicyDetail key={`${user.id}:${companyId}:${orderId}`} actorKey={user.id} orderId={orderId} companyId={companyId}/>;
}
function ReviewDetail({companyId,actorKey,refreshSignal}:{companyId:string;actorKey:string;refreshSignal:number}){
  const [refresh,setRefresh]=useState(0);
  const key=`${actorKey}:${companyId}:${refresh}:${refreshSignal}`;
  const loadOffline=useCallback(()=>listOfflineDeclarations(companyId),[companyId]);
  const loadRepayment=useCallback(()=>getRepaymentReview(companyId),[companyId]);
  const offline=useRead<OfflineDeclaration[]>(key,loadOffline);
  const repayment=useRead<{rows:RepaymentRow[];truncated:boolean}>(key,loadRepayment);
  return <div className="space-y-4 border-t pt-3" data-testid="oa-fin-pay-002-finance-review">
    <button type="button" className="text-xs underline" onClick={()=>{setRefresh(n=>n+1);}}>Refresh collection and repayment review</button>
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Offline collection evidence inbox</h3>
      <p className="text-xs text-muted-foreground">Declarations are not verified receipts. Cash acceptance, bank matching and cheque realization remain governed separately.</p>
      <ReadStatus result={offline}/>
      {offline.state==="ready"&&(offline.value.length===0?<p className="text-xs text-muted-foreground">No declarations returned by Core.</p>:<div className="max-h-72 overflow-auto space-y-2">
        {offline.value.map(row=><div className="rounded-md border p-2 text-sm space-y-1" key={row.id}>
          <p>{row.mode.replace(/_/g," ")} · {money(row.amountMinor,row.currency)}</p>
          <p className="break-all text-xs">Order {row.orderId.slice(0,8)} · Reference {row.reference}</p>
          <p className="text-xs font-medium">{row.state.replace(/_/g," ")}</p>
        </div>)}
      </div>)}
    </section>
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Repayment and credit exposure review</h3>
      <p className="text-xs text-muted-foreground">Sanctioned credit is not repayment. Due dates and adjustments remain subject to reconciliation. Automatic credit authorization is not enabled.</p>
      <ReadStatus result={repayment}/>
      {repayment.state==="ready"&&<>
        {repayment.value.truncated&&<p role="status" className="text-xs font-medium">Showing at most 100 invoices. Not a complete company exposure total.</p>}
        {repayment.value.rows.length===0?<p className="text-xs text-muted-foreground">No issued invoices returned by Core.</p>:<div className="max-h-72 overflow-auto space-y-2">
          {repayment.value.rows.map(row=><div className="rounded-md border p-2 text-sm space-y-1" key={row.invoiceId}>
            <p className="font-medium break-all">{row.invoiceNumber}</p>
            <p>Verified payment {money(row.cashMinor,row.currency)} · Wallet applied {money(row.walletMinor,row.currency)}</p>
            <p>Sanctioned credit {money(row.creditMinor,row.currency)}</p>
            <p>Unpaid before adjustments {money(row.unpaidMinor,row.currency)}</p>
            <p className="text-xs text-muted-foreground">Adjustments: {row.adjustmentCount} · {row.dueDateConfirmed&&row.dueDate?`Due ${row.dueDate}`:"Due date unconfirmed"}{row.ambiguous?" · Ambiguous invoice binding":""}</p>
          </div>)}
        </div>}
      </>}
    </section>
  </div>;
}
export function CompanyCollectionReview({companyId,refreshSignal=0}:{companyId:string;refreshSignal?:number}){
  const {user,role}=useAuth();
  if(!user||!FINANCE_ROLES.has(normalizeRole(role)??""))return null;
  return <ReviewDetail key={`${user.id}:${companyId}`} actorKey={user.id} companyId={companyId} refreshSignal={refreshSignal}/>;
}
