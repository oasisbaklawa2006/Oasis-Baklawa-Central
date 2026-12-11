import { useCallback, useEffect, useRef, useState } from "react";
import { CompanyCollectionReview } from "@/components/admin/OaFinPay002ReviewPanels";
import { OaFinPay002ActionCenter, type ActionSection } from "@/components/admin/OaFinPay002ActionCenter";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { normalizeRole } from "@/lib/auth-routing";
import { getStagedPolicy, publishStagedPolicy, listWalletWithdrawals, type StagedPolicy, type AdvanceTier, type WithdrawalRow } from "@/lib/order-authority/oaFinPay002Client";

const MANAGEMENT = new Set(["OWNER","ADMIN","SUPER_ADMIN"]);
const READERS = new Set([...MANAGEMENT,"FINANCE_HEAD","FINANCE_EXEC"]);
const TIER_LABELS:Record<AdvanceTier,string> = {zero:"0% advance",general:"30% — rounded upward to ₹500",priority:"100% priority dispatch"};
type Company = {id:string;name:string};
export function financeCompanyOptions(rows:readonly {company_id?:string|null;company?:{business_name?:string|null}|null}[]):Company[]{
  const options=new Map<string,Company>();
  for(const row of rows){if(row.company_id&&!options.has(row.company_id))options.set(row.company_id,{id:row.company_id,name:row.company?.business_name??row.company_id});}
  return [...options.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}
function CompanyPolicyDetail({companyId,editable,showWallet,refreshSignal,onRefresh}:{companyId:string;editable:boolean;showWallet:boolean;refreshSignal:number;onRefresh:()=>void}){
  const {user}=useAuth();
  const [policy,setPolicy]=useState<StagedPolicy|null>(null);
  // A prepared draft has its own base version; background reads never rewrite it.
  const [draft,setDraft]=useState<{tier:AdvanceTier;production:boolean;baseVersion:number}|null>(null);
  const [reason,setReason]=useState("");
  const [evidence,setEvidence]=useState("");
  const [wallet,setWallet]=useState<WithdrawalRow[]|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [walletError,setWalletError]=useState<string|null>(null);
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState<string|null>(null);
  const seq=useRef(0);
  const mounted=useRef(false);
  const inFlight=useRef(false);
  const retry=useRef<{identity:string;key:string}|null>(null);
  const load=useCallback(async()=>{
    const request=++seq.current;
    setLoading(true);setPolicy(null);setWallet(null);setError(null);setWalletError(null);
    const settled=await Promise.allSettled([getStagedPolicy(companyId),...(showWallet?[listWalletWithdrawals(companyId)]:[])]);
    const p=settled[0];
    if(seq.current!==request)return;
    if(p.status==="fulfilled"){
      const fresh=p.value as StagedPolicy;
      setPolicy(fresh);
    }else setError(p.reason instanceof Error?p.reason.message:"Policy read unavailable");
    // The withdrawal read is requested only when the wallet queue is shown.
    if(showWallet){
      const w=settled[1];
      if(w.status==="fulfilled")setWallet(w.value as WithdrawalRow[]);
      else setWalletError(w.reason instanceof Error?w.reason.message:"Withdrawal queue unavailable");
    }
    setLoading(false);
  },[companyId,showWallet]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;}},[]);
  useEffect(()=>{void load();return()=>{seq.current+=1;}},[load,refreshSignal]);
  const tier=draft?.tier??policy?.tier??"general";
  const production=draft?.production??policy?.productionWithoutAdvance??false;
  const conflicted=!!draft&&!!policy&&draft.baseVersion!==policy.version;
  const input=policy?{companyId,expectedVersion:draft?.baseVersion??policy.version,tier,productionWithoutAdvance:production,reason,evidenceReference:evidence}:null;
  const identity=user&&input?JSON.stringify([user.id,input]):null;
  const pending=retry.current;
  // A lost response can leave a committed version behind. Permit only the
  // exact previous request/key to reconcile that outcome, never a stale edit.
  const sameKeyRecovery=identity!==null&&pending!==null&&pending.identity===identity;
  const ensureDraft=()=>{if(policy)setDraft(previous=>previous??{tier:policy.tier,production:policy.productionWithoutAdvance,baseVersion:policy.version});};
  const discardDraft=()=>{setDraft(null);setReason("");setEvidence("");retry.current=null;setMessage(null);};
  const save=async()=>{
    if(!input||!identity||!editable||inFlight.current||loading||(conflicted&&!sameKeyRecovery)||!reason.trim()||!evidence.trim())return;
    const key=pending&&pending.identity===identity?pending.key:crypto.randomUUID();
    retry.current={identity,key};
    inFlight.current=true;setSaving(true);setMessage(null);
    try{
      const version=await publishStagedPolicy({...input,idempotencyKey:key});
      // The parent owns actor/company invalidation, even when this detail was
      // replaced during publication. Only this instance's local state is guarded.
      onRefresh();
      if(!mounted.current)return;
      setMessage(`Staged policy version ${version} recorded. No existing order or release was changed.`);
      setDraft(null);setReason("");setEvidence("");retry.current=null;
      // Retire a read that may have started while the write was pending.
      seq.current+=1;setPolicy(null);
    }catch{
      if(!mounted.current)return;
      setMessage("Publication was not confirmed. Refresh Core facts before retrying. No policy or release success is assumed.");
    }finally{
      inFlight.current=false;if(mounted.current)setSaving(false);
    }
  };
  return <div className="space-y-3" data-testid="oa-fin-pay-002-company-policy">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-semibold">OA-FIN-PAY-002 commercial policy</p>
      <Button type="button" variant="outline" size="sm" disabled={loading||saving} onClick={()=>{onRefresh();}}>Refresh Core facts</Button>
    </div>
    {loading&&<p role="status" className="text-sm text-muted-foreground">Loading governed policy…</p>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {policy&&<>
      <p className="text-sm">Version {policy.version} · {TIER_LABELS[policy.tier]} · 24-hour accepted-order transfer window</p>
      <p className="text-xs text-muted-foreground">Staged only. Existing production and dispatch clearance remains authoritative; this policy is not yet active.</p>
      {editable&&<div className="grid gap-3 sm:grid-cols-2">
        {conflicted&&<p role="alert" className="sm:col-span-2 text-sm text-destructive">{sameKeyRecovery?"Core policy changed after an unconfirmed publication. Recover the exact prior request, or explicitly discard the draft.":"Core policy changed since this draft was prepared. Discard the draft explicitly before editing the new version."}</p>}
        {draft&&<Button type="button" variant="outline" size="sm" disabled={saving} onClick={discardDraft}>Discard prepared draft</Button>}
        <label className="space-y-1 text-sm">Advance tier
          <select className="block w-full rounded-md border bg-background p-2" value={tier} disabled={saving||conflicted} onChange={e=>{const value=e.target.value as AdvanceTier;setDraft(previous=>({tier:value,production:value==="priority"?false:previous?.production??policy.productionWithoutAdvance,baseVersion:previous?.baseVersion??policy.version}));}}>
            {Object.entries(TIER_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={production} disabled={saving||conflicted||tier==="priority"} onChange={e=>{const value=e.target.checked;setDraft(previous=>({tier:previous?.tier??policy.tier,production:value,baseVersion:previous?.baseVersion??policy.version}));}}/>Permit production without advance (staged policy)</label>
        <label className="text-sm">Approval reason<input className="block w-full rounded-md border bg-background p-2" value={reason} maxLength={512} disabled={saving||conflicted} onChange={e=>{ensureDraft();setReason(e.target.value);}}/></label>
        <label className="text-sm">Approval evidence reference<input className="block w-full rounded-md border bg-background p-2" value={evidence} maxLength={256} disabled={saving||conflicted} onChange={e=>{ensureDraft();setEvidence(e.target.value);}}/></label>
        <Button type="button" disabled={saving||loading||(conflicted&&!sameKeyRecovery)||!reason.trim()||!evidence.trim()} onClick={()=>{void save();}}>{saving?"Recording…":conflicted&&sameKeyRecovery?"Recover previous publication":"Record staged policy"}</Button>
      </div>}
    </>}
    {message&&<p role="status" className="text-sm">{message}</p>}
    {showWallet&&<div className="space-y-2 border-t pt-3">
      <h3 className="font-semibold text-sm">Wallet withdrawal review queue</h3>
      <p className="text-xs text-muted-foreground">Read-only until beneficiary verification and payout authority are certified. No bank payout is initiated here.</p>
      {walletError&&<p role="alert" className="text-sm text-destructive">{walletError}</p>}
      {wallet?.length===0&&<p className="text-sm text-muted-foreground">No withdrawal requests returned by Core.</p>}
      {wallet?.map(w=><div key={w.requestId} className="rounded-md border p-2 text-sm flex flex-wrap gap-3"><span>{w.requestId.slice(0,8)}</span><span>₹{(w.amountMinor/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})}</span><span>{w.status}</span></div>)}
    </div>}
  </div>;
}
export function StagedCommercialPolicyPanel({companies,allowEdit=false,showWallet=false,actionSections=[]}:{companies:readonly Company[];allowEdit?:boolean;showWallet?:boolean;actionSections?:readonly ActionSection[]}){
  const {user,role}=useAuth();
  const normalized=normalizeRole(role)??"";
  const [selected,setSelected]=useState("");
  const [factsByScope,setFactsByScope]=useState(()=>new Map<string,number>());
  const company=companies.find(c=>c.id===selected);
  const scope=user&&company?JSON.stringify([user.id,company.id]):"";
  const facts=factsByScope.get(scope)||0;
  // Each callback retains the actor/company of the mutation that created it.
  // A late completion refreshes that scope, never the newly selected company.
  const refreshFacts=useCallback(()=>{
    if(!scope)return;
    setFactsByScope(previous=>{
      const next=new Map(previous);
      next.set(scope,(previous.get(scope)||0)+1);
      return next;
    });
  },[scope]);
  if(!user||!READERS.has(normalized))return null;
  const editable=allowEdit&&MANAGEMENT.has(normalized);
  return <section className="rounded-xl border bg-card p-4 space-y-3" aria-label="Staged commercial policy">
    <label className="block text-sm font-medium">Inspect customer commercial policy
      <select value={company?.id??""} onChange={e=>{setSelected(e.target.value);}} className="mt-1 block w-full rounded-md border bg-background p-2">
        <option value="">Select company</option>
        {companies.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
    {company&&<CompanyPolicyDetail key={`${user.id}:${company.id}`} companyId={company.id} editable={editable} showWallet={showWallet} refreshSignal={facts} onRefresh={refreshFacts}/>}
    {company&&showWallet&&<CompanyCollectionReview companyId={company.id} refreshSignal={facts}/>}
    {company&&actionSections.length>0&&<OaFinPay002ActionCenter companyId={company.id} sections={actionSections} refreshSignal={facts} onConfirmed={refreshFacts}/>}
  </section>;
}
