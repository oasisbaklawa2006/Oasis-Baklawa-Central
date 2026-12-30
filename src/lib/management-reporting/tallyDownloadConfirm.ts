/** Shows the scope and warnings of a Tally export before the file is saved. */
export function confirmTallyDownload(input: {
  periodStart: string;
  periodEnd: string;
  companyLabel: string;
  orderCount: number;
  lineCount: number;
  warnings: string[];
}): boolean {
  const lines = [
    "Download Tally export?",
    "",
    `Period: ${input.periodStart.slice(0, 10)} to ${input.periodEnd.slice(0, 10)}`,
    `Company: ${input.companyLabel}`,
    `Orders: ${input.orderCount}`,
    `Lines: ${input.lineCount}`,
    `Warnings: ${input.warnings.length}`,
    ...input.warnings.slice(0, 5).map((w) => `- ${w}`),
  ];
  if (input.warnings.length > 5) lines.push(`- and ${input.warnings.length - 5} more`);
  return window.confirm(lines.join("\n"));
}
