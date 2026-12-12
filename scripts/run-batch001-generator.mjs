/** Local, declared Vite runner for offline report generators. Never invokes npx or starts a listening server. */
import { createServer } from "vite";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const allowed = new Set([
  "generate-batch001-catalogue-readiness.ts",
  "generate-batch001-first5-pilot-pack.ts",
  "generate-batch001-launch-readiness-wave.ts",
]);

export async function runBatch001Generator(entry) {
  if (!allowed.has(entry)) throw new Error("Unrecognized Batch 001 report generator");
  const server = await createServer({
    root,
    configFile: false,
    envFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    resolve: { alias: { "@": fileURLToPath(new URL("../src/", import.meta.url)) } },
  });
  try {
    await server.ssrLoadModule("/scripts/" + entry);
  } finally {
    await server.close();
  }
}
