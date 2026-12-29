import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { resolveGovernedStorageAccessUrl } from "@/lib/document-storage/documentStorageClient";
import { attachmentStorageKey } from "./attachmentStorageKey";

type Attachment = { url: string; mime: string } | "not_downloaded";

/** The saved file for one customer message, or null when none was saved. */
async function loadAttachment(providerMessageId: string): Promise<Attachment | null> {
  // The processing-events table is not in the generated client types.
  const db = supabase as unknown as SupabaseClient;
  const evidence = await db
    .from("whatsapp_commercial_evidence")
    .select("id")
    .eq("provider_message_id", providerMessageId);
  if (evidence.error) throw evidence.error;
  const ids = (evidence.data ?? []).map((row: { id: string }) => row.id);
  if (ids.length === 0) return null;

  const events = await db
    .from("whatsapp_media_processing_events")
    .select("state,detail")
    .in("evidence_id", ids)
    .in("state", ["SUCCEEDED", "FAILED"]);
  if (events.error) throw events.error;
  const rows = (events.data ?? []) as { state: string; detail: unknown }[];
  const saved = rows.find((row) => row.state === "SUCCEEDED");
  if (!saved) return rows.length > 0 ? "not_downloaded" : null;
  const detail = (saved.detail ?? {}) as { attachment_url?: unknown; mime_type?: unknown };
  const storageKey = attachmentStorageKey(detail.attachment_url);
  if (!storageKey) return null;

  const url = await resolveGovernedStorageAccessUrl(supabase, {
    bucket: "whatsapp_attachments",
    storageKey,
    visibility: "protected",
  });
  return { url, mime: typeof detail.mime_type === "string" ? detail.mime_type : "" };
}

export function OperatorInboxAttachment({
  providerMessageId,
  processingState,
}: {
  providerMessageId: string;
  /** Reloads once the download finishes while the conversation is open. */
  processingState: string | undefined;
}) {
  const [file, setFile] = useState<Attachment | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    setFailed(false);
    loadAttachment(providerMessageId).then(
      (loaded) => {
        if (current) setFile(loaded);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [providerMessageId, processingState]);

  if (failed) return <p className="mb-1 text-xs">Could not load the file. Reload the page to try again.</p>;
  if (!file) return null;
  if (file === "not_downloaded") {
    return <p className="mb-1 text-xs font-medium">The file did not download. Ask the customer to send it again.</p>;
  }

  if (file.mime.startsWith("image/")) {
    return (
      <a href={file.url} target="_blank" rel="noopener noreferrer" className="mb-1 block">
        <img src={file.url} alt="Sent by the customer" className="max-h-64 w-auto max-w-full rounded" />
      </a>
    );
  }
  if (file.mime.startsWith("audio/")) return <audio controls src={file.url} className="mb-1 w-full" />;
  if (file.mime.startsWith("video/")) return <video controls src={file.url} className="mb-1 max-h-64 w-full rounded" />;
  return (
    <a href={file.url} target="_blank" rel="noopener noreferrer" className="mb-1 block text-sm font-medium underline">
      {file.mime === "application/pdf" ? "Open PDF" : "Open file"}
    </a>
  );
}
