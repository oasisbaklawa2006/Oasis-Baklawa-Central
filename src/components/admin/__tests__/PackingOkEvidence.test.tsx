import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import { PackingOkEvidence } from "../PackingOkEvidence";

const ID = "55555555-5555-4555-8555-555555555555";
const OTHER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const row = { event_type: "packing_ok", source_id: ID, occurred_at: "2026-12-09T08:00:00Z", acknowledged_at: null };
const mock = (data: unknown, error: unknown = null) => ({ rpc: vi.fn().mockResolvedValue({data,error}) }) as unknown as CoreRpcClient & {rpc: ReturnType<typeof vi.fn>};
const click = () => fireEvent.click(screen.getByRole("button", {name:"Check Core packing evidence"}));

describe("PackingOkEvidence", () => {
  it("makes only an explicit read RPC and never infers acknowledgement", async () => {
    const client = mock([row]);
    render(<PackingOkEvidence issueId={ID} client={client}/>);
    expect(client.rpc).not.toHaveBeenCalled();
    click();
    expect(await screen.findByText("Core packing OK issued: "+row.occurred_at)).toBeInTheDocument();
    expect(screen.getByText("Core receipt acknowledgement not evidenced.")).toBeInTheDocument();
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith("floor_packing_ok_v1",{p_issue_id:ID});
  });
  it("renders only Core's acknowledgement and clears it on retry", async () => {
    const client=mock([{...row,acknowledged_at:"2026-12-09T09:00:00Z"}]);
    render(<PackingOkEvidence issueId={ID} client={client}/>);
    click();
    expect(await screen.findByText("Core receipt acknowledged: 2026-12-09T09:00:00Z")).toBeInTheDocument();
    client.rpc.mockResolvedValue({data:[],error:null});
    click();
    expect(await screen.findByText(/No Core packing evidence returned/)).toBeInTheDocument();
    expect(screen.queryByText(/Core receipt acknowledged:/)).not.toBeInTheDocument();
  });
  it("fails closed on missing RPC, permits explicit retry", async () => {
    const client=mock(null,{code:"PGRST202"});
    render(<PackingOkEvidence issueId={ID} client={client}/>);
    click();
    expect(await screen.findByText(/contract is not deployed/)).toBeInTheDocument();
    client.rpc.mockResolvedValue({data:[row],error:null});
    click();
    expect(await screen.findByText(/Core packing OK issued:/)).toBeInTheDocument();
  });
  it("does not carry prior evidence across issue identity changes", async () => {
    let finish!: (value: unknown)=>void;
    const client=mock([]);
    client.rpc.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    const {rerender}=render(<PackingOkEvidence issueId={ID} client={client}/>);
    click();
    rerender(<PackingOkEvidence issueId={OTHER} client={client}/>);
    await act(async()=>{finish({data:[row],error:null});});
    expect(screen.queryByText(/Core packing OK issued:/)).not.toBeInTheDocument();
    click();
    expect(await screen.findByText(/No Core packing evidence returned/)).toBeInTheDocument();
    expect(client.rpc).toHaveBeenLastCalledWith("floor_packing_ok_v1",{p_issue_id:OTHER});
  });
});
