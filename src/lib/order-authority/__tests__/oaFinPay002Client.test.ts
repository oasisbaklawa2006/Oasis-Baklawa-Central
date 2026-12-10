import { describe,expect,it,vi } from "vitest";
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
import { parseStagedPolicy,getStagedPolicy,publishStagedPolicy,listWalletWithdrawals } from "../oaFinPay002Client";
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
});
