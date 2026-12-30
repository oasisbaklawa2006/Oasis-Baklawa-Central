import { supabase } from "@/integrations/supabase/client";

export interface AccountDeletionRequest {
  request_id: string;
  user_id: string | null;
  customer_name: string | null;
  company_id: string | null;
  company_name: string | null;
  reason: string | null;
  status: string;
  requested_at: string;
  decided_at: string | null;
  decided_by: string | null;
  decision_note: string | null;
}

export type AccountDeletionDecision = "in_review" | "completed" | "rejected";

// Not in the generated types until Core #756 is released and they are refreshed.
type DeletionRpcClient = {
  rpc: (name: string, args: Record<string, unknown>) =>
    PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
};
const client = () => supabase as unknown as DeletionRpcClient;

const FRIENDLY_ERRORS: Record<string, string> = {
  ACCOUNT_DELETION_ADMIN_REQUIRED: "Only an administrator can handle deletion requests.",
  ACCOUNT_DELETION_NOTE_REQUIRED: "Enter an outcome note of up to 1,000 characters.",
  ACCOUNT_DELETION_REQUEST_NOT_FOUND: "This request no longer exists. Refresh the list.",
  ACCOUNT_DELETION_REQUEST_CLOSED: "This request is already closed. Refresh the list.",
  ACCOUNT_DELETION_CUSTOMER_ONLY: "This login cannot be deleted from here. Staff logins are removed on the Users page.",
};

function friendlyError(error: { code?: string; message: string }, fallback: string) {
  // PostgREST reports a function that the backend does not have yet as PGRST202.
  if (error.code === "PGRST202") return new Error("Deletion requests are not available until the Core release for them is live.");
  return new Error(FRIENDLY_ERRORS[error.message] ?? fallback);
}

export async function listAccountDeletionRequests(): Promise<AccountDeletionRequest[]> {
  const { data, error } = await client().rpc("list_customer_account_deletion_requests_v1", { p_include_closed: true });
  if (error) throw friendlyError(error, "Could not load the deletion requests.");
  if (!Array.isArray(data)) throw new Error("Could not load the deletion requests.");
  return data as AccountDeletionRequest[];
}

export async function decideAccountDeletionRequest(requestId: string, status: AccountDeletionDecision, note: string) {
  const unconfirmed = "The change could not be confirmed. Refresh the list before trying again.";
  const { data, error } = await client().rpc("decide_customer_account_deletion_v1", {
    p_request_id: requestId, p_status: status, p_note: note.trim() || null,
  });
  if (error) throw friendlyError(error, unconfirmed);
  const saved = Array.isArray(data) ? (data[0] as { status?: string } | undefined) : undefined;
  if (saved?.status !== status) throw new Error(unconfirmed);
}

/** Deletes the customer's login and contact details. Cannot be undone. */
export async function eraseCustomerAccount(requestId: string, note: string) {
  const unconfirmed = "The deletion could not be confirmed. Refresh the list before trying again.";
  const { data, error } = await client().rpc("erase_customer_account_v1", {
    p_request_id: requestId, p_note: note.trim() || null,
  });
  if (error) throw friendlyError(error, unconfirmed);
  const saved = Array.isArray(data) ? (data[0] as { status?: string } | undefined) : undefined;
  if (saved?.status !== "completed") throw new Error(unconfirmed);
}
