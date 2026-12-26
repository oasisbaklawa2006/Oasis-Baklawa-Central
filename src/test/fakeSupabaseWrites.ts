import { vi } from "vitest";

export type FakeCall = {
  table: string;
  op: "select" | "insert" | "update" | "delete";
  payload?: unknown;
  filters: Array<[method: string, ...args: unknown[]]>;
};
export type FakeResult = { data?: unknown; error?: { code?: string; message: string } | null; count?: number | null };

/**
 * Minimal PostgREST builder: every chain resolves through `respond`, and every executed call is
 * recorded. Returning undefined means "no rows, no error", which is how a policy-blocked write looks.
 */
export function createFakeDb() {
  const calls: FakeCall[] = [];
  const state: { respond: (call: FakeCall) => FakeResult | undefined } = { respond: () => undefined };

  const from = (table: string) => {
    const call: FakeCall = { table, op: "select", filters: [] };
    let execution: Promise<unknown> | undefined;
    const run = () => {
      execution ??= Promise.resolve().then(() => {
        calls.push(call);
        return { data: [], error: null, ...state.respond(call) };
      });
      return execution;
    };
    const builder: unknown = new Proxy({}, {
      get(_target, property) {
        const method = String(property);
        if (method === "then") {
          return (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => run().then(resolve, reject);
        }
        return (...args: unknown[]) => {
          if (method === "insert" || method === "update" || method === "delete") {
            call.op = method;
            call.payload = args[0];
          } else {
            call.filters.push([method, ...args]);
          }
          return builder;
        };
      },
    });
    return builder;
  };

  return {
    calls,
    writes: (table?: string) => calls.filter((c) => c.op !== "select" && (!table || c.table === table)),
    respondWith: (respond: (call: FakeCall) => FakeResult | undefined) => { state.respond = respond; },
    reset: () => { calls.length = 0; state.respond = () => undefined; },
    client: { from, rpc: vi.fn(), functions: { invoke: vi.fn() }, auth: {
      signInWithOtp: vi.fn(),
      mfa: { getAuthenticatorAssuranceLevel: () => Promise.resolve({ data: { currentLevel: "aal2", nextLevel: "aal2" }, error: null }) },
    } },
  };
}
