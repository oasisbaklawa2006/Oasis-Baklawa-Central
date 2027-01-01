import type { ReadModelMetadata } from "@/lib/execution-read-models";

export function GovernanceBoardLiveNotice({
  meta,
  loading,
  loadError,
  showEmptyLiveMessage,
  showPreviewCards,
  showUnavailableMessage,
}: {
  meta: ReadModelMetadata;
  loading: boolean;
  loadError: string | null;
  showEmptyLiveMessage: boolean;
  showPreviewCards: boolean;
  showUnavailableMessage: boolean;
}) {
  if (loading) {
    return <p className="text-sm text-muted-foreground">Loading orders…</p>;
  }
  if (loadError) {
    return (
      <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
        Orders could not be loaded. Refresh the page, or ask an administrator if it keeps happening.
      </p>
    );
  }
  if (showUnavailableMessage) {
    return (
      <p className="rounded-md border border-amber-600/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-100">
        Order information is not available to your account right now.
      </p>
    );
  }
  if (showEmptyLiveMessage) {
    return (
      <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
        No orders need attention here right now.
      </p>
    );
  }
  if (showPreviewCards) {
    return (
      <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
        These are sample cards, not real orders.
      </p>
    );
  }
  if (meta.projectionSource === "live" && meta.missingSignals.length > 0) {
    return <p className="text-sm text-muted-foreground">Some order information is missing, so a card may be incomplete.</p>;
  }
  return null;
}
