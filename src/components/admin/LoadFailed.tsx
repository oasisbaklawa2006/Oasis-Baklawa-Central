import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Shown in place of a list or totals when the read failed, so a failure never looks like "nothing there". */
export function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" className="mx-auto my-10 flex max-w-md flex-col items-center gap-3 rounded-xl border border-destructive/40 bg-card p-6 text-center">
      <p className="text-sm font-semibold text-destructive">Could not load {what}.</p>
      <p className="text-sm text-muted-foreground">This does not mean there is nothing there. Check your connection and try again.</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw className="mr-1 h-4 w-4" aria-hidden /> Try again
      </Button>
    </div>
  );
}
