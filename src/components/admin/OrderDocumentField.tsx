import { useId, useState } from "react";
import { FileCheck2, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { coreErrorText } from "@/lib/coreErrorText";
import { executeGovernedUpload } from "@/lib/document-storage";

/** Uploads one finance document (PDF or photo) for an order and hands back its stored reference. */
export function OrderDocumentField({ label, orderId, actorId, value, onChange, documentClass = "finance_payment_evidence" }: {
  label: string;
  orderId: string;
  actorId: string;
  value: string;
  /** Finance evidence unless the document is a dispatch photo. */
  documentClass?: "finance_payment_evidence" | "packing_proof";
  onChange: (reference: string) => void;
}) {
  const id = useId();
  const [uploading, setUploading] = useState(false);
  const [fileName, setFileName] = useState("");

  const attach = async (file: File) => {
    setUploading(true);
    try {
      const stored = await executeGovernedUpload(
        supabase,
        { documentClass, file, binding: { orderId }, actorUserId: actorId, provenance: "central_admin_ui" },
        file,
      );
      setFileName(file.name);
      onChange(stored.canonicalRef);
    } catch (error) {
      toast.error(coreErrorText(error, "The file could not be uploaded."));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-1">
      <label
        htmlFor={id}
        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-dashed bg-background px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-ring hover:bg-muted/40"
      >
        {uploading ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden /> : value ? <FileCheck2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden /> : <Upload className="h-4 w-4 shrink-0" aria-hidden />}
        <span className="min-w-0 break-words">{uploading ? "Uploading…" : value ? `${label}: ${fileName || "attached"}` : `${label} (${documentClass === "packing_proof" ? "photo" : "PDF or photo"})`}</span>
      </label>
      <input
        id={id}
        type="file"
        className="sr-only"
        aria-label={label}
        accept={documentClass === "packing_proof" ? "image/jpeg,image/png,image/webp" : "application/pdf,image/jpeg,image/png,image/webp"}
        disabled={uploading}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void attach(file);
        }}
      />
    </div>
  );
}
