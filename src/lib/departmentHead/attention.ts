export interface HeadJob {
  id: string;
  status: string;
  produced_qty: number | null;
  product: { name: string | null } | null;
}
export interface OpenPause { job_id: string; reason: string; comment: string | null }
export interface OpenIssue { job_id: string; issue_type: string; comment: string | null }
export interface InTransit { id: string; quantity: number; batch_number: string | null; job: { product: { name: string | null } | null } | null }

export interface Item { id: string; title: string; detail: string }
export interface Group { title: string; items: Item[] }

const nameOf = (value: { product: { name: string | null } | null } | null | undefined) => value?.product?.name ?? "Unknown product";
const words = (...parts: (string | null)[]) => parts.filter(Boolean).join(": ").replace(/_/g, " ");

/** What the head of a department has to act on, most urgent first. Empty groups are left out. */
export function needsAttention(jobs: HeadJob[], pauses: OpenPause[], issues: OpenIssue[], inTransit: InTransit[]): Group[] {
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const stopped = jobs.filter((job) => job.status === "paused").map((job) => {
    const pause = pauses.find((p) => p.job_id === job.id);
    return { id: job.id, title: nameOf(job), detail: pause ? words(pause.reason, pause.comment) : "No reason recorded" };
  });
  const problems = issues.map((issue, index) => ({ id: `${issue.job_id}-${index}`, title: nameOf(byId.get(issue.job_id)), detail: words(issue.issue_type, issue.comment) }));
  const waiting = jobs.filter((job) => job.status === "pending").map((job) => ({ id: job.id, title: nameOf(job), detail: "Not accepted yet" }));
  const unsent = jobs.filter((job) => job.status === "completed" && Number(job.produced_qty) > 0)
    .map((job) => ({ id: job.id, title: nameOf(job), detail: "Made, not yet left for Ready Goods" }));
  const unreceived = inTransit.map((t) => ({ id: t.id, title: nameOf(t.job), detail: `${t.quantity} sent${t.batch_number ? ` in batch ${t.batch_number}` : ""}, not yet accepted` }));
  return [
    { title: "Stopped", items: stopped },
    { title: "Open problems", items: problems },
    { title: "Waiting to be accepted", items: waiting },
    { title: "Not sent to Ready Goods", items: unsent },
    { title: "Ready Goods has not accepted", items: unreceived },
  ].filter((group) => group.items.length > 0);
}
