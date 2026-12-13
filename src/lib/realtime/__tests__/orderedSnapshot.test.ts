import { describe, expect, it } from "vitest";
import { beginOrderedSnapshot } from "../orderedSnapshot";

function deferred() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>((res) => { resolve = res; });
  return { promise, resolve };
}

describe("overlapping order and order-item snapshots", () => {
  it("publishes completed orders while a companion snapshot is still signing", async () => {
    const started = { current: 0 };
    const published = { current: 0 };
    const orders: string[] = [];
    const first = deferred();
    const second = deferred();
    const third = deferred();
    const read = async (signing: Promise<string>) => {
      const snapshot = beginOrderedSnapshot(started, published);
      const result = await signing;
      snapshot.publish(() => { orders.push(result); });
    };
    const a = read(first.promise);
    const b = read(second.promise);
    first.resolve("orders A");
    await a;
    expect(orders).toEqual(["orders A"]);
    const c = read(third.promise);
    second.resolve("orders B");
    await b;
    expect(orders).toEqual(["orders A", "orders B"]);
    third.resolve("orders C");
    await c;
    expect(orders).toEqual(["orders A", "orders B", "orders C"]);
  });

  it("rejects a late older result once a newer snapshot has published", async () => {
    const started = { current: 0 };
    const published = { current: 0 };
    const old = beginOrderedSnapshot(started, published);
    const fresh = beginOrderedSnapshot(started, published);
    const orders: string[] = [];
    expect(fresh.publish(() => { orders.push("fresh"); })).toBe(true);
    expect(old.canPublish()).toBe(false);
    expect(old.publish(() => { orders.push("stale"); })).toBe(false);
    expect(orders).toEqual(["fresh"]);
  });

  it("never publishes an aborted snapshot even before another read finishes", () => {
    const started = { current: 0 };
    const published = { current: 0 };
    const abort = new AbortController();
    const old = beginOrderedSnapshot(started, published, abort.signal);
    const fresh = beginOrderedSnapshot(started, published);
    const orders: string[] = [];
    abort.abort();
    expect(old.canPublish()).toBe(false);
    expect(old.publish(() => { orders.push("aborted"); })).toBe(false);
    expect(fresh.publish(() => { orders.push("fresh"); })).toBe(true);
    expect(orders).toEqual(["fresh"]);
  });
});
