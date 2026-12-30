import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AccountDeletionRequests from "../AccountDeletionRequests";

const mock = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc } }));

const listRpc = "list_customer_account_deletion_requests_v1";
const decideRpc = "decide_customer_account_deletion_v1";
const request = {
  request_id: "60000000-0000-4000-8000-000000000006",
  user_id: "user-id",
  customer_name: "Asha Buyer",
  company_id: "company-id",
  company_name: "Sweet Shop",
  reason: "Closing the shop",
  status: "requested",
  requested_at: "2026-12-23T10:00:00Z",
  decided_at: null as string | null,
  decided_by: null,
  decision_note: null as string | null,
};
let rows: (typeof request)[];
let listError: { code?: string; message: string } | null;
let decide: (args: { p_status: string; p_note: string | null }) => { data: unknown; error: unknown };

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><AccountDeletionRequests actorId="admin-id" /></QueryClientProvider>);
}

beforeEach(() => {
  vi.resetAllMocks();
  rows = [{ ...request }];
  listError = null;
  decide = (args) => {
    rows = rows.map((row) => ({ ...row, status: args.p_status, decision_note: args.p_note }));
    return { data: [{ request_id: request.request_id, status: args.p_status, decided_at: "x" }], error: null };
  };
  mock.rpc.mockImplementation(async (name: string, args: never) => {
    if (name === listRpc) return listError ? { data: null, error: listError } : { data: rows, error: null };
    if (name === decideRpc) return decide(args);
    throw new Error(`Unexpected RPC ${name}`);
  });
});

const decideCalls = () => mock.rpc.mock.calls.filter(([name]) => name === decideRpc);

describe("AccountDeletionRequests", () => {
  it("lists who asked and says what deletes and what only records", async () => {
    mount();
    expect(await screen.findByText("Asha Buyer")).toBeInTheDocument();
    expect(screen.getByText(/Sweet Shop/)).toBeInTheDocument();
    expect(screen.getByText(/Closing the shop/)).toBeInTheDocument();
    expect(screen.getByText(/cannot be undone/)).toBeInTheDocument();
  });

  it("starts a review without a note", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Start review" }));
    expect(await screen.findByText("In review")).toBeInTheDocument();
    expect(mock.rpc).toHaveBeenCalledWith(decideRpc, {
      p_request_id: request.request_id, p_status: "in_review", p_note: null,
    });
    expect(screen.queryByRole("button", { name: "Start review" })).not.toBeInTheDocument();
  });

  it("needs a note before an outcome can be recorded", async () => {
    mount();
    const complete = await screen.findByRole("button", { name: "Record as deleted" });
    expect(complete).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reject request" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Outcome note"), { target: { value: "  Login removed, invoices kept  " } });
    fireEvent.click(complete);
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith(decideRpc, {
      p_request_id: request.request_id, p_status: "completed", p_note: "Login removed, invoices kept",
    }));
    expect(await screen.findByText("Recorded as deleted")).toBeInTheDocument();
  });

  it("deletes only after a second confirmation", async () => {
    mock.rpc.mockImplementation(async (name: string) => {
      if (name === listRpc) return { data: rows, error: null };
      rows = rows.map((row) => ({ ...row, status: "completed" }));
      return { data: [{ request_id: request.request_id, status: "completed" }], error: null };
    });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Delete account now" }));
    expect(mock.rpc).not.toHaveBeenCalledWith("erase_customer_account_v1", expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete for good" }));
    expect(await screen.findByText("Recorded as deleted")).toBeInTheDocument();
    expect(mock.rpc).toHaveBeenCalledWith("erase_customer_account_v1", { p_request_id: request.request_id, p_note: null });
  });

  it("shows a refusal and keeps the note", async () => {
    decide = () => ({ data: null, error: { code: "55000", message: "ACCOUNT_DELETION_REQUEST_CLOSED" } });
    mount();
    fireEvent.change(await screen.findByLabelText("Outcome note"), { target: { value: "Duplicate" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject request" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already closed");
    expect(screen.getByLabelText("Outcome note")).toHaveValue("Duplicate");
    expect(decideCalls()).toHaveLength(1);
  });

  it("does not claim success when the backend confirms no row", async () => {
    decide = () => ({ data: [], error: null });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Start review" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be confirmed");
  });

  it("shows closed requests without actions", async () => {
    rows = [{ ...request, status: "cancelled" }];
    mount();
    expect(await screen.findByText("Cancelled by customer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject request" })).not.toBeInTheDocument();
  });

  it("explains when the Core release is not live yet", async () => {
    listError = { code: "PGRST202", message: "Could not find the function" };
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("not available until the Core release");
  });

  it("does not present a failed read as an empty list", async () => {
    listError = { code: "42501", message: "ACCOUNT_DELETION_ADMIN_REQUIRED" };
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("Only an administrator");
    expect(screen.queryByText("No deletion requests.")).not.toBeInTheDocument();
  });

  it("says when there are none", async () => {
    rows = [];
    mount();
    expect(await screen.findByText("No deletion requests.")).toBeInTheDocument();
  });
});
