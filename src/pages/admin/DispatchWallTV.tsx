import { useCallback, useEffect, useState } from "react";
import { DepartmentWall, type WallCard } from "@/components/tv/DepartmentWall";
import { dueText, loadDispatchBoard, orderLabel, type DispatchWallBoard } from "@/lib/dispatchTv/dispatchTv";
import { factoryTime } from "@/lib/packingFloor/packingFloor";
import { withTimeout } from "@/lib/query-timeout";

const REFRESH_MS = 30_000;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Dispatch wall display. Read only, and no money: everyone on the floor can see it. */
export default function DispatchWallTV() {
  const [board, setBoard] = useState<DispatchWallBoard | null>(null);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const refresh = useCallback(async () => {
    try {
      setBoard(await withTimeout(loadDispatchBoard()));
      setError(false);
    } catch {
      // A wall must never show an old queue as the current one.
      setBoard(null);
      setError(true);
    }
    setNow(new Date());
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, REFRESH_MS);
    return () => { window.clearInterval(timer); };
  }, [refresh]);

  const orders = board?.orders ?? [];
  const today = board?.today ?? "";
  const cards: WallCard[] = orders.map((order) => {
    const due = dueText(order, today);
    return {
      key: order.order_id,
      badge: order.cleared ? "Load" : "Hold",
      tone: order.cleared ? "ok" : "partial",
      dueNow: due === "Late" || due === "Today",
      title: `${orderLabel(order)} • ${order.customer ?? "Unknown customer"}`,
      aside: due,
      item: plural(order.items, "item"),
      quantity: order.cartons ? plural(order.cartons, "carton") : "No cartons recorded",
      note: order.instructions
        ?? ([order.courier, order.tracking].filter(Boolean).join(" • ")
          || (order.cleared ? "Cleared to load" : "Not cleared yet. Do not load.")),
    };
  });

  const hidden = board ? board.total - orders.length : 0;
  return (
    <DepartmentWall
      testId="dispatch-wall"
      title="Dispatch"
      subtitle="Packed orders waiting to leave"
      clock={factoryTime(now)}
      updated={error ? "Not updating" : board ? "Live" : "Loading"}
      stale={error}
      alert={error ? "The dispatch queue could not be read. Retrying." : board?.late ? `${plural(board.late, "order")} past the dispatch date` : ""}
      cardsTitle="Waiting to leave"
      cards={cards}
      empty={<p className="text-[30px] font-semibold">{error ? "The dispatch queue could not be read." : board ? "No packed orders are waiting." : "Loading"}</p>}
      tableTitle="Loading order"
      columns={["ORDER", "CARTONS", "ITEMS", "DUE"]}
      rows={orders.map((order) => {
        const due = dueText(order, today);
        return { key: order.order_id, cells: [orderLabel(order), String(order.cartons), String(order.items), due], alert: due === "Late" };
      })}
      factsTitle="Today"
      facts={board ? [
        { tone: "ok", text: `Cleared to load: ${board.cleared}` },
        { tone: board.total - board.cleared ? "partial" : "ok", text: `Not cleared yet: ${board.total - board.cleared}` },
        { tone: board.due_today ? "partial" : "ok", text: `Due today: ${board.due_today}` },
        { tone: board.late ? "urgent" : "ok", text: `Late: ${board.late}` },
        ...(hidden > 0 ? [{ tone: "idle" as const, text: `${hidden} more orders are not shown` }] : []),
      ] : []}
      footer="Load only orders marked LOAD. This screen is read only."
    />
  );
}
