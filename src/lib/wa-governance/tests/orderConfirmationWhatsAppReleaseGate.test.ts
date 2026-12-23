import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const orderPageSource = readFileSync(
  join(import.meta.dirname, "../../../pages/admin/OrderManagement.tsx"),
  "utf8",
);

describe("WA-100: Central order confirmation fail-closed WhatsApp gate", () => {
  it("does not invoke the legacy sender on either order transition", () => {
    expect(orderPageSource).not.toContain(
      'supabase.functions.invoke("send-whatsapp"',
    );
  });

  it("preserves governed credit and prepaid transitions", () => {
    expect(orderPageSource).toContain(
      'await releaseOrderToInProduction(orderId, "on_credit")',
    );
    expect(orderPageSource).toContain(
      "await confirmPrepaidOrderAwaitingAdvance(orderId)",
    );
  });

  it("never tells staff that a message was sent or queued", () => {
    expect(
      orderPageSource.match(/WhatsApp not sent: recipient authorization/g),
    ).toHaveLength(1);
    expect(orderPageSource).toContain(
      "only if order notices are on and their permission is recorded",
    );
    expect(orderPageSource).not.toContain(
      'toast.success("WhatsApp notification queued"',
    );
  });
});
