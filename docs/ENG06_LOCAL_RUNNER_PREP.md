# ENG-06 source-only repair candidate

Based on Central #718 head e6858d77ef24d46d68001b9b4b57e93ac99277e6. Copilot identified undeclared npx vite-node invocations after the Vitest 4 upgrade. The three existing launchers now use the already pinned Vite package via an allowlisted middleware-mode SSR loader, with no application config, env file, listener or registry fallback. No lockfile change.

Before approval: strict npm ci in disposable checkout; deny network after install; run all three launchers and compare generated report structures and output paths with old runner (normalize generated date); ensure process exits and no listener exists; full regression + production build + Playwright, independent review. Do not commit generated reports. Inspect any other vite-node invocation before widening scope. This preparation is not certified and does not activate any release.
