/** "awaiting_final_payment" as "Awaiting final payment". */
export function statusWords(status: string): string {
  const words = status.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
