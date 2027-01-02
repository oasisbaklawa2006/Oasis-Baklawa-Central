import { useState, type ChangeEvent } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { customerRowsFromSheet, pickCustomerSheet, type CustomerUploadRow } from "@/lib/client-governance/customerUpload";

interface UploadResult {
  total: number;
  add: number;
  skipped: { reason: string; count: number }[];
  skipped_rows: { row: number; name: string; reason: string }[];
}

interface Preview {
  fileName: string;
  rows: CustomerUploadRow[];
  result: UploadResult;
}

type ImportRpc = (
  fn: "import_customers_v1",
  args: { p_rows: CustomerUploadRow[]; p_commit: boolean; p_expected_add: number | null; p_source: string },
) => Promise<{ data: UploadResult | null; error: { message: string } | null }>;

async function runImport(rows: CustomerUploadRow[], fileName: string, expectedAdd: number | null): Promise<UploadResult> {
  const rpc = supabase.rpc.bind(supabase) as unknown as ImportRpc;
  const { data, error } = await rpc("import_customers_v1", {
    p_rows: rows,
    p_commit: expectedAdd !== null,
    p_expected_add: expectedAdd,
    p_source: fileName,
  });
  if (error || !data) throw new Error(error?.message ?? "The server returned nothing.");
  return data;
}

async function readRows(file: File): Promise<CustomerUploadRow[]> {
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const sheets = await readXlsxFile(file);
  const name = pickCustomerSheet(sheets.map((s) => s.sheet));
  const sheet = sheets.find((s) => s.sheet === name);
  return sheet ? customerRowsFromSheet(sheet.data) : [];
}

const message = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");

export function CustomerUploadDialog({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [added, setAdded] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const reset = () => {
    setPreview(null);
    setAdded(null);
    setProblem(null);
  };

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    reset();
    setBusy(true);
    try {
      const rows = await readRows(file);
      if (rows.length === 0) {
        setProblem("No customer names and mobile numbers were found in this file.");
        return;
      }
      setPreview({ fileName: file.name, rows, result: await runImport(rows, file.name, null) });
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!preview) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await runImport(preview.rows, preview.fileName, preview.result.add);
      setAdded(result.add);
      setPreview(null);
      toast.success(`${result.add} customers added`);
      onAdded();
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
    }
  };

  const left = preview ? preview.result.total - preview.result.add : 0;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        Upload customer list
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Upload customer list</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Choose an Excel file. You will see what will be added before anything is saved. No logins are created and no
            messages are sent.
          </p>
          <input
            type="file"
            accept=".xlsx"
            aria-label="Customer list file"
            disabled={busy}
            onChange={(event) => {
              void choose(event);
            }}
            className="text-sm"
          />
          {busy && (
            <p className="flex items-center gap-2 text-sm" role="status">
              <Loader2 className="animate-spin" size={16} /> Working…
            </p>
          )}
          {problem && (
            <p className="break-words text-sm text-destructive" role="alert">
              {problem}
            </p>
          )}
          {preview && (
            <div className="space-y-3">
              <p className="text-sm font-semibold">
                {preview.result.add} of {preview.result.total} customers will be added. {left} will be left out.
              </p>
              {preview.result.skipped.length > 0 && (
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {preview.result.skipped.map((s) => (
                    <li key={s.reason}>
                      {s.reason}: {s.count}
                    </li>
                  ))}
                </ul>
              )}
              {preview.result.skipped_rows.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer">See who is left out</summary>
                  <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto">
                    {preview.result.skipped_rows.slice(0, 300).map((s) => (
                      <li key={s.row}>
                        {s.name || "(no name)"}: {s.reason}
                      </li>
                    ))}
                  </ul>
                  {preview.result.skipped_rows.length > 300 && <p className="mt-1">Showing the first 300.</p>}
                </details>
              )}
              <Button
                type="button"
                className="min-h-11 w-full"
                disabled={busy || preview.result.add === 0}
                onClick={() => {
                  void confirm();
                }}
              >
                Add {preview.result.add} customers
              </Button>
            </div>
          )}
          {added !== null && <p className="text-sm font-semibold">{added} customers were added.</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
