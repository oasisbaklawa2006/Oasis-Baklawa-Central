import { Link } from "react-router-dom";
import {
  DIRECT_STOCK_WRITES_CLOSED_MESSAGE,
  READY_GOODS_ROUTE,
} from "@/lib/inventory-reservations/directStockWrites";

export function DirectStockWritesClosedNotice() {
  return (
    <p
      role="note"
      className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-100"
    >
      {DIRECT_STOCK_WRITES_CLOSED_MESSAGE}{" "}
      <Link to={READY_GOODS_ROUTE} className="font-semibold underline">
        Open Ready Goods
      </Link>
    </p>
  );
}
