import type { GovernedMetric, MetricSemantics } from "@/lib/management-reporting";

function semanticsBand(semantics: MetricSemantics): string {
  if (semantics === "observed") return "border-ops-olive-leaf/40 bg-ops-olive-leaf/5";
  if (semantics === "forecast") return "border-ops-sunlit-clay/40 bg-ops-sunlit-clay/5";
  return "border-ops-copperwood/40 bg-ops-copperwood/5";
}

function semanticsLabel(semantics: MetricSemantics): string {
  if (semantics === "observed") return "Observed";
  if (semantics === "forecast") return "Forecast";
  return "Unavailable";
}

type Props = {
  label: string;
  metric: GovernedMetric<number>;
  formatValue?: (value: number) => string;
};

export default function GovernedMetricTile({ label, metric, formatValue }: Props) {
  const display =
    metric.semantics === "unavailable"
      ? "Unavailable"
      : formatValue
        ? formatValue(metric.value)
        : metric.value.toLocaleString("en-IN");

  return (
    <div className={`rounded-xl border p-4 ${semanticsBand(metric.semantics)}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ops-olive-grey">{label}</span>
        <span className="rounded-full border border-ops-border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-ops-secondary-ink">
          {semanticsLabel(metric.semantics)}
        </span>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-ops-espresso">{display}</p>
      <details className="mt-1 text-xs text-ops-secondary-ink">
        <summary className="min-h-8 cursor-pointer py-1">About this number</summary>
        <p>{metric.source}</p>
        {metric.blocker ? <p className="mt-1">{metric.blocker}</p> : null}
      </details>
    </div>
  );
}
