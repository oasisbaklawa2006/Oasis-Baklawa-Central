import { describe, expect, it } from "vitest";
import { dispatchRoles, productionRoles, storeRoles } from "../roleActions";
import type { StoreRow } from "@/lib/packingFloor/storeWork";

const texts = (roles: { role: string; text: string }[]) => roles.map((r) => `${r.role}: ${r.text}`);

describe("production wall", () => {
  const job = (name: string, status: string, toGo: number) => ({ name, status, toGo, left: toGo ? `${toGo} kg to go` : "All made" });

  it("gives the head, the makers and the sender one job each, in wall order", () => {
    expect(texts(productionRoles([job("Kitta", "pending", 10), job("Assiyah", "paused", 4), job("Jumbo Nest", "in_production", 3), job("Bake Roll", "in_production", 0)])))
      .toEqual(["Department head: Clear the stoppage on Assiyah", "Makers: Make Jumbo Nest", "Send to store: Send Bake Roll to Ready Goods"]);
  });

  it("asks the head to accept when nothing is stopped, and never leaves a role blank", () => {
    expect(texts(productionRoles([job("Kitta", "pending", 10), job("Cone", "pending", 2)])))
      .toEqual(["Department head: Accept 2 new jobs", "Makers: Nothing to make now", "Send to store: Nothing to send"]);
  });
});

describe("store wall", () => {
  const row = (reference: string, status: string, tone: StoreRow["tone"]): StoreRow => ({ key: reference, priority: 1, reference, destination: "Packing & Assembly", dispatch: "", availability: "", status, tone, today: false });

  it("separates preparing, handing over and chasing", () => {
    expect(texts(storeRoles([row("SO-1", "NOT AVAILABLE", "late"), row("SO-2", "NEW REQUEST", "plain"), row("SO-3", "READY, WAITING FOR PICK-UP", "ready")])))
      .toEqual(["Picker: Prepare SO-2", "Handover: Give out SO-3", "Store head: Chase SO-1"]);
  });

  it("sends an item with no stock to the head, not the picker", () => {
    expect(texts(storeRoles([row("SO-4", "AWAITING STOCK", "wait")]))).toEqual(["Picker: Nothing to prepare", "Handover: Nothing to hand over", "Store head: Get stock for SO-4"]);
  });
});

describe("dispatch wall", () => {
  it("never tells the loader to load a held order", () => {
    expect(texts(dispatchRoles({ ready: [], waiting: ["SO-7"], held: ["SO-8", "SO-9"] })))
      .toEqual(["Loader: Nothing cleared to load", "Dispatch head: Get SO-7 cleared", "Finance hold: Do not load SO-8"]);
  });
});
