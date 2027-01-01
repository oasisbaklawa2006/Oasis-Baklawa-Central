import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, Loader2, MessageCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatWhatNeedsMeNowAge,
  whatNeedsMeNowTruncationNotices,
  type WhatNeedsMeNowDomainStatus,
  type WhatNeedsMeNowItem,
  type WhatNeedsMeNowResult,
} from "@/lib/appverse/whatNeedsMeNow";
import type { WhatNeedsMeNowStatus } from "@/hooks/useWhatNeedsMeNow";

const CATEGORY_LABEL: Record<WhatNeedsMeNowItem["category"], string> = {
  whatsapp: "WhatsApp",
  support_complaint: "Complaint",
  gifting_enquiry: "Enquiry",
};

/** Rows shown per group before "Show all", so a backlog cannot bury the rest of the page. */
const PREVIEW_PER_GROUP = 3;

const GROUPS: ReadonlyArray<{ category: WhatNeedsMeNowItem["category"]; plural: string }> = [
  { category: "whatsapp", plural: "WhatsApp senders" },
  { category: "support_complaint", plural: "complaints" },
  { category: "gifting_enquiry", plural: "enquiries" },
];

function domainMessages(domains: WhatNeedsMeNowResult["domains"]): string[] {
  const lines: string[] = [];
  const push = (label: string, status: WhatNeedsMeNowDomainStatus) => {
    if (status.state === "unavailable") lines.push(`${label}: ${status.reason}`);
    if (status.state === "skipped" && label === "WhatsApp") lines.push(`${label}: ${status.reason}`);
  };
  push("WhatsApp", domains.whatsapp);
  push("Support", domains.support);
  push("Gifting", domains.gifting);
  return lines;
}

function allDomainsReadable(domains: WhatNeedsMeNowResult["domains"]): boolean {
  const readable = (s: WhatNeedsMeNowDomainStatus) => s.state === "ok" || s.state === "skipped";
  return readable(domains.whatsapp) && readable(domains.support) && readable(domains.gifting);
}

type Props = {
  status: WhatNeedsMeNowStatus;
  result: WhatNeedsMeNowResult | null;
  loadError: string | null;
  onRetry: () => void;
};

export default function WhatNeedsMeNowPanel({ status, result, loadError, onRetry }: Props) {
  const now = Date.now();
  const [expanded, setExpanded] = useState<ReadonlySet<WhatNeedsMeNowItem["category"]>>(new Set());
  const groups = GROUPS.map((group) => ({
    ...group,
    items: (result?.items ?? [])
      .filter((item) => item.category === group.category)
      .sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt)),
  })).filter((group) => group.items.length > 0);
  const toggle = (category: WhatNeedsMeNowItem["category"]) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(category)) next.add(category);
      return next;
    });
  };
  const warnings = result ? domainMessages(result.domains) : [];
  const truncationNotices = result ? whatNeedsMeNowTruncationNotices(result.domains) : [];
  const showEmpty =
    result &&
    result.items.length === 0 &&
    allDomainsReadable(result.domains) &&
  !loadError;

  if (status === "loading" && !result) {
    return (
      <section className="space-y-3" aria-label="What needs me now">
        <Skeleton className="h-8 w-48 rounded-lg" />
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
      </section>
    );
  }

  return (
    <section className="space-y-4" aria-labelledby="what-needs-me-now-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="what-needs-me-now-title" className="text-lg font-semibold text-[hsl(var(--appverse-espresso))]">
            What needs me now
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            New WhatsApp messages, complaints, and website enquiries. Newest first.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" className="min-h-10 gap-2 self-start" onClick={onRetry}>
          {status === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Refresh
        </Button>
      </div>

      {loadError ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Home list unavailable</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      ) : null}

      {warnings.length > 0 ? (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Some sources could not be read</AlertTitle>
          <AlertDescription>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-sm">
              {warnings.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      {truncationNotices.length > 0 ? (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>More not shown</AlertTitle>
          <AlertDescription>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-sm">
              {truncationNotices.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      {showEmpty ? (
        <p className="rounded-2xl border border-dashed border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          No new messages, complaints or enquiries in what we could read. If you expected one, refresh or open the WhatsApp inbox
          and Support screens directly.
        </p>
      ) : null}

      {groups.map((group) => {
        const open = expanded.has(group.category);
        return (
          <div key={group.category} className="space-y-2">
            <ul className="space-y-2">
              {(open ? group.items : group.items.slice(0, PREVIEW_PER_GROUP)).map((item) => (
                <li key={item.id}>
                  <Link
                    to={item.route}
                    className="flex min-h-[4.5rem] items-center gap-3 rounded-2xl border border-border/80 bg-card px-4 py-3 transition-colors hover:bg-[hsl(var(--appverse-utility))]"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[hsl(var(--appverse-premium))] text-[hsl(var(--appverse-olive))]">
                      <MessageCircle className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                          {CATEGORY_LABEL[item.category]}
                        </span>
                        <span className="text-[10px] text-muted-foreground">· {formatWhatNeedsMeNowAge(item.openedAt, now)}</span>
                        <span className="text-[10px] text-muted-foreground">· Owner: {item.ownerLabel}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-sm font-medium text-[hsl(var(--appverse-espresso))]">
                        {item.title}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">{item.detail}</span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
            {group.items.length > PREVIEW_PER_GROUP ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-10 w-full"
                aria-expanded={open}
                onClick={() => {
                  toggle(group.category);
                }}
              >
                {open ? `Show fewer ${group.plural}` : `Show all ${group.items.length} ${group.plural}`}
              </Button>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}