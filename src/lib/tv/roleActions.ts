import type { StoreRow } from "@/lib/packingFloor/storeWork";

/** One action for each person at a wall, taken from the rows the wall already shows, in the order it shows them. */
export interface RoleLine { role: string; text: string; detail: string; busy: boolean }

const line = (role: string, text: string | null, detail: string, idle: string): RoleLine =>
  ({ role, text: text ?? idle, detail: text ? detail : "", busy: text !== null });
const more = (count: number, what: string) => (count > 1 ? `${count - 1} more ${what}` : "");

export interface ProductionWork { name: string; status: string; toGo: number; left: string }
export function productionRoles(jobs: ProductionWork[]): RoleLine[] {
  const paused = jobs.filter((j) => j.status === "paused");
  const pending = jobs.filter((j) => j.status === "pending");
  const making = jobs.filter((j) => (j.status === "accepted" || j.status === "in_production") && j.toGo > 0);
  const made = jobs.filter((j) => j.toGo <= 0);
  const head = paused.length ? `Clear the stoppage on ${paused[0].name}`
    : pending.length ? `Accept ${pending.length} new ${pending.length === 1 ? "job" : "jobs"}` : null;
  return [
    line("Department head", head, paused.length ? more(paused.length, "stopped") : pending[0]?.name ?? "", "Nothing waiting on you"),
    line("Makers", making.length ? `Make ${making[0].name}` : null, making[0]?.left ?? "", "Nothing to make now"),
    line("Send to store", made.length ? `Send ${made[0].name} to Ready Goods` : null, more(made.length, "to send"), "Nothing to send"),
  ];
}

export function storeRoles(rows: StoreRow[]): RoleLine[] {
  const noStock = (r: StoreRow) => r.status === "AWAITING STOCK";
  const prepare = rows.filter((r) => (r.tone === "plain" || r.tone === "wait" || r.tone === "part") && !noStock(r));
  const ready = rows.filter((r) => r.tone === "ready");
  const late = rows.filter((r) => r.tone === "late");
  const short = rows.filter(noStock);
  return [
    line("Picker", prepare.length ? `Prepare ${prepare[0].reference}` : null, prepare[0]?.destination ?? "", "Nothing to prepare"),
    line("Handover", ready.length ? `Give out ${ready[0].reference}` : null, ready[0]?.destination ?? "", "Nothing to hand over"),
    line("Store head", late.length ? `Chase ${late[0].reference}` : short.length ? `Get stock for ${short[0].reference}` : null,
      late.length ? more(late.length, "late") : short[0]?.destination ?? "", "Nothing is late"),
  ];
}

export function dispatchRoles({ ready, waiting, held }: { ready: string[]; waiting: string[]; held: string[] }): RoleLine[] {
  return [
    line("Loader", ready.length ? `Load ${ready[0]}` : null, more(ready.length, "cleared"), "Nothing cleared to load"),
    line("Dispatch head", waiting.length ? `Get ${waiting[0]} cleared` : null, more(waiting.length, "packed"), "Nothing waiting on you"),
    line("Finance hold", held.length ? `Do not load ${held[0]}` : null, more(held.length, "held"), "Nothing is held"),
  ];
}
