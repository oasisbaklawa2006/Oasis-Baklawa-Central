import { useEffect, useState } from "react";
import { AlertTriangle, Bell } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAlertsDrawerItems, type AlertsDrawerItem } from "@/lib/appverse/fetchAlertsDrawerItems";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { useAppverseShellContainer } from "./AppverseShellContainer";

/**
 * H07 (Alerts drawer). The on-demand, openable counterpart to
 * PanicAlertBanner's ambient banner -- same real notification_outbox
 * critical/pending-or-failed feed, read once per open rather than polled.
 * Reading an alert here never changes its own status; the "Readback"
 * section says so explicitly, per the design pack.
 */
export default function AppverseAlertsDrawer() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AlertsDrawerItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shellContainer = useAppverseShellContainer();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    fetchAlertsDrawerItems(supabase).then((res) => {
      if (cancelled) return;
      setItems(res.items);
      setError(res.error);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="sm" aria-label="Open alerts" className="gap-1.5">
          <Bell className="h-4 w-4" aria-hidden="true" />
        </Button>
      </SheetTrigger>
      <SheetContent data-testid="alerts-drawer" container={shellContainer}>
        <SheetHeader>
          <SheetTitle>Alerts</SheetTitle>
          <SheetDescription>Critical alerts needing action across the organisation.</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-3">
          <h3 className="eyebrow">Needs action</h3>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : error ? (
            <p role="alert" className="text-sm text-destructive">
              Alerts could not be loaded: {error}
            </p>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="alerts-drawer-empty">
              No critical alerts right now.
            </p>
          ) : (
            <ul className="space-y-2">
              {items.map((item) => (
                <li key={item.id} className="flex items-start gap-2 rounded-xl border border-border p-3 text-sm" data-testid={`alert-item-${item.id}`}>
                  <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-destructive" aria-hidden="true" />
                  <span>
                    {item.eventType ?? "Alert"}
                    {item.messageBody ? ` · ${item.messageBody.slice(0, 120)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-6 space-y-2">
          <h3 className="eyebrow">Readback</h3>
          <p className="text-sm text-muted-foreground">
            Alerts here are read-only. Opening or closing this drawer never changes an
            alert&apos;s own status -- act on it from its own record.
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
