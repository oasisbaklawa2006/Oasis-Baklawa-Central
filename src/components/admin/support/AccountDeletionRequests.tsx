import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  decideAccountDeletionRequest,
  eraseCustomerAccount,
  listAccountDeletionRequests,
  type AccountDeletionDecision,
  type AccountDeletionRequest,
} from "@/lib/support/accountDeletionRequests";

const STATUS_LABELS: Partial<Record<string, string>> = {
  requested: "Requested",
  in_review: "In review",
  completed: "Recorded as deleted",
  rejected: "Rejected",
  cancelled: "Cancelled by customer",
};

const formatIst = (value: string) => `${new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
}).format(new Date(value))} IST`;

const messageOf = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

export default function AccountDeletionRequests({ actorId }: { actorId: string }) {
  const requests = useQuery({
    queryKey: ["customer-account-deletion-requests", actorId],
    queryFn: listAccountDeletionRequests,
    retry: false,
  });

  return (
    <section aria-label="Account deletion requests" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          "Delete account now" removes the login and contact details and cannot be undone. "Record as deleted" only
          notes a deletion you already did by hand. Orders and invoices are kept either way.
        </p>
        <Button type="button" variant="outline" size="sm" disabled={requests.isFetching}
          onClick={() => void requests.refetch()}>Refresh requests</Button>
      </div>
      {requests.isPending && <p role="status">Loading deletion requests…</p>}
      {requests.isError && (
        <p role="alert" className="text-sm text-destructive">
          {messageOf(requests.error, "Could not load the deletion requests.")}
          {requests.data && " The list below is from the previous read."}
        </p>
      )}
      {requests.data?.length === 0 && <p className="text-sm text-muted-foreground">No deletion requests.</p>}
      {requests.data?.map((request) => (
        <DeletionRequestCard key={request.request_id} request={request} refresh={requests.refetch} />
      ))}
    </section>
  );
}

function DeletionRequestCard({ request, refresh }: { request: AccountDeletionRequest; refresh: () => Promise<unknown> }) {
  const noteId = useId();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const isOpen = request.status === "requested" || request.status === "in_review";

  async function decide(status: AccountDeletionDecision | "erase") {
    setBusy(true);
    setError("");
    try {
      if (status === "erase") await eraseCustomerAccount(request.request_id, note);
      else await decideAccountDeletionRequest(request.request_id, status, status === "in_review" ? "" : note);
      await refresh();
    } catch (failure) {
      setError(messageOf(failure, "The change could not be confirmed. Refresh the list before trying again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="space-y-2 rounded-lg border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{request.customer_name ?? "Unnamed customer"}</h3>
        <span>{STATUS_LABELS[request.status] ?? request.status}</span>
      </div>
      <p className="text-muted-foreground">{request.company_name ?? "No company"} · asked {formatIst(request.requested_at)}</p>
      <p className="break-all text-xs">Customer login ID · {request.user_id ?? "removed"}</p>
      {request.reason && <p className="whitespace-pre-wrap break-words">Reason: {request.reason}</p>}
      {request.decision_note && <p className="whitespace-pre-wrap break-words">Outcome note on record: {request.decision_note}</p>}
      {isOpen && (
        <div className="space-y-2 border-t pt-3">
          <label htmlFor={noteId} className="font-medium">Outcome note</label>
          <Textarea id={noteId} maxLength={1000} value={note} disabled={busy}
            onChange={(event) => { setNote(event.target.value); }} />
          <div className="flex flex-wrap gap-2">
            {request.status === "requested" && (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void decide("in_review")}>Start review</Button>
            )}
            <Button type="button" size="sm" disabled={busy || !note.trim()} onClick={() => void decide("completed")}>Record as deleted</Button>
            <Button type="button" size="sm" variant="outline" disabled={busy || !note.trim()} onClick={() => void decide("rejected")}>Reject request</Button>
          </div>
          {request.user_id && !confirming && (
            <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => { setConfirming(true); }}>Delete account now</Button>
          )}
          {confirming && (
            <div role="group" aria-label="Confirm account deletion" className="space-y-2 rounded-md border border-destructive p-3">
              <p>Delete the login and contact details of {request.customer_name ?? "this customer"}? This cannot be undone.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void decide("erase")}>Yes, delete for good</Button>
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setConfirming(false); }}>Keep account</Button>
              </div>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </article>
  );
}
