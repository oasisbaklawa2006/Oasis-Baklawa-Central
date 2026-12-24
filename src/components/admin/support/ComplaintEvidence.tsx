import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { SIGNED_URL_TTL_SECONDS } from "@/lib/document-storage/documentStoragePolicy";
import { loadComplaintEvidence, type ComplaintEvidenceItem } from "@/lib/support/complaintEvidence";

// Renew the links well before they expire, so an open ticket never shows a dead one.
const LINK_REFRESH_MS = (SIGNED_URL_TTL_SECONDS * 1000 * 3) / 4;

export default function ComplaintEvidence({ complaintId, actorId }: { complaintId: string; actorId: string }) {
  const evidence = useQuery({
    queryKey: ["commercial-complaint-evidence", actorId, complaintId],
    queryFn: () => loadComplaintEvidence(complaintId),
    retry: false,
    // Drop the links on close: a reopened ticket would restart the refresh timer on links that are already old.
    gcTime: 0,
    staleTime: LINK_REFRESH_MS,
    refetchInterval: LINK_REFRESH_MS,
  });

  if (evidence.isPending) return <p role="status">Loading claim evidence…</p>;
  if (evidence.isError) {
    return <div className="space-y-2">
      <p role="alert">Could not load the claim evidence.</p>
      <Button type="button" variant="outline" size="sm" disabled={evidence.isFetching}
        onClick={() => void evidence.refetch()}>Retry evidence</Button>
    </div>;
  }

  const { complaintType, description, items } = evidence.data;
  return (
    <section aria-label="Claim evidence" className="space-y-2 border-t pt-3">
      <h3 className="font-semibold">Claim evidence · {complaintType.replace(/_/g, " ").toLowerCase()}</h3>
      <p className="whitespace-pre-wrap break-words">{description}</p>
      {items.length === 0 ? <p>The buyer attached no evidence.</p> : (
        <ul className="flex flex-wrap items-start gap-3">
          {items.map((item, index) => <li key={index} className="max-w-full"><EvidenceItem item={item} number={index + 1} /></li>)}
        </ul>
      )}
    </section>
  );
}

function EvidenceItem({ item, number }: { item: ComplaintEvidenceItem; number: number }) {
  // Remembered by link, so a renewed link gets a fresh try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (item.kind === "text") return <p className="whitespace-pre-wrap break-words rounded-md border p-2">{item.text}</p>;
  if (item.kind === "unknown") return <p className="rounded-md border p-2">Unrecognised evidence entry {number}.</p>;
  if (!item.url || item.url === failedUrl) return <p className="rounded-md border p-2">Claim {item.isPdf ? "document" : "photo"} {number} could not be opened.</p>;
  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer" className="block text-primary underline">
      {item.isPdf
        ? `Open claim document ${number} (PDF)`
        : <img src={item.url} alt={`Claim photo ${number}`} loading="lazy" onError={() => { setFailedUrl(item.url); }}
            className="h-32 w-32 rounded-md border object-cover" />}
    </a>
  );
}
