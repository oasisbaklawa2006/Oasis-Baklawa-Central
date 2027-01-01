/** Used by vite.config.ts at build time only. Nothing in the app imports this file. */
const LIVE_PROJECT_REF = "tcxvcatsqqertcnycuop";

export function assertPreviewUsesTestDatabase(env: Record<string, string | undefined>): void {
  if (env.VERCEL_ENV === "preview" && env.VITE_SUPABASE_URL?.includes(LIVE_PROJECT_REF)) {
    throw new Error("Preview builds must not use the live database. Point the Preview variables at a test project.");
  }
}
