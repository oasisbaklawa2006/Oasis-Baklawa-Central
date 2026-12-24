/**
 * Core refuses reservation and stock-balance writes made directly from Central: signed-in users have no
 * insert or update privilege on inventory_reservations, inventory_reservation_allocations or
 * inventory_stock_balances. Stock is reserved in Ready Goods, through the Core function reserve_rgs_stock.
 */
export const DIRECT_STOCK_WRITES_OPEN = false;

export const READY_GOODS_ROUTE = "/admin/ready-goods";

export const DIRECT_STOCK_WRITES_CLOSED_MESSAGE =
  "Stock can't be reserved or deducted from this screen. Reserve it in Ready Goods.";
