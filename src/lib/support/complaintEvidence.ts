import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { resolveGovernedStorageAccessUrl } from "@/lib/document-storage/documentStorageClient";

/** Core creates this private bucket and checks every file reference when a claim is filed. */
const COMPLAINT_EVIDENCE_BUCKET = "complaint-evidence";

export type ComplaintEvidenceItem =
  | { kind: "file"; isPdf: boolean; url: string | null }
  | { kind: "text"; text: string }
  | { kind: "unknown" };

export interface ComplaintEvidenceFacts {
  complaintType: string;
  description: string;
  items: ComplaintEvidenceItem[];
}

function filePath(reference: Json): string | null {
  if (!reference || typeof reference !== "object" || Array.isArray(reference)) return null;
  if (reference.kind !== "storage_object" || reference.bucket_id !== COMPLAINT_EVIDENCE_BUCKET) return null;
  return typeof reference.object_path === "string" ? reference.object_path : null;
}

async function toItem(reference: Json): Promise<ComplaintEvidenceItem> {
  // Buyers can type anything here, so text is never turned into a link.
  if (typeof reference === "string") return { kind: "text", text: reference };
  const storageKey = filePath(reference);
  if (!storageKey) return { kind: "unknown" };
  const isPdf = storageKey.toLowerCase().endsWith(".pdf");
  try {
    const url = await resolveGovernedStorageAccessUrl(supabase, {
      bucket: COMPLAINT_EVIDENCE_BUCKET, storageKey, visibility: "private",
    });
    return { kind: "file", isPdf, url };
  } catch {
    return { kind: "file", isPdf, url: null };
  }
}

export async function loadComplaintEvidence(complaintId: string): Promise<ComplaintEvidenceFacts> {
  const { data, error } = await supabase
    .from("commercial_complaints")
    .select("complaint_type, description, evidence_references")
    .eq("id", complaintId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Complaint not readable");
  const references = Array.isArray(data.evidence_references) ? data.evidence_references : [data.evidence_references];
  return {
    complaintType: data.complaint_type,
    description: data.description,
    items: await Promise.all(references.map(toItem)),
  };
}
