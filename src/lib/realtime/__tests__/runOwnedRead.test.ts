import { describe, expect, it, vi } from "vitest";
import { runOwnedRead } from "../runOwnedRead";

function deferred() {
  let resolve!: (value: string) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<string>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("latest request loading ownership", () => {
  it("keeps loading true when aborted A settles while B is pending", async () => {
    const generation = { current: 0 };
    const a = deferred();
    const b = deferred();
    const abortA = new AbortController();
    let loading = false;
    let result = "initial";
    const onSettled = vi.fn(() => { loading = false; });
    const start = (p: Promise<string>, signal?: AbortSignal) =>
      runOwnedRead(generation, signal, async (canPublish) => {
        loading = true;
        const value = await p;
        if (canPublish()) result = value;
      }, onSettled);
    const requestA = start(a.promise, abortA.signal);
    abortA.abort();
    const requestB = start(b.promise);
    a.resolve("stale");
    await requestA;
    expect(loading).toBe(true);
    expect(result).toBe("initial");
    expect(onSettled).not.toHaveBeenCalled();
    b.resolve("fresh");
    await requestB;
    expect(loading).toBe(false);
    expect(result).toBe("fresh");
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it("ignores stale non-aborted results and clears the current failed request only", async () => {
    const generation = { current: 0 };
    const a = deferred();
    const b = deferred();
    const publish = vi.fn();
    const finish = vi.fn();
    const start = (p: Promise<string>) => runOwnedRead(generation, undefined, async (canPublish) => {
      const value = await p;
      if (canPublish()) publish(value);
    }, finish);
    const old = start(a.promise);
    const latest = start(b.promise);
    a.resolve("old");
    await old;
    expect(publish).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
    const assertion = expect(latest).rejects.toThrow("failed");
    b.reject(new Error("failed"));
    await assertion;
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it("does not claim ownership for a signal already aborted", async () => {
    const generation = { current: 3 };
    const abort = new AbortController();
    abort.abort();
    const read = vi.fn(async () => {});
    const finish = vi.fn();
    await runOwnedRead(generation, abort.signal, read, finish);
    expect(generation.current).toBe(3);
    expect(read).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
  });
});
