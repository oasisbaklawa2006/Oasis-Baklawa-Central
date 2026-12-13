# Indusfood Wave 2 — proposed Trace and Buyer dependency-security assignments

Owner instruction: 14 December 2026, Post-Wave-1 Rebase & Wave 2 Finish. Parent authority: APPVERSE-LINK-01 / appverse-completion-final-linking-20260915. Baseline Central 335e8f39b90e64e30b76e31a0698e9e6b4b277b8.

**Review status:** This isolated change proposes formal repository-local routing; it does not attest that the assignments are already registered on main. CODEOWNER acceptance and merge are required. No programme state or dependency-graph gate is changed.

## Trace

ASM-ID: APPVERSE-TRACE-DEPSEC-01
THREAD-ID: trace-wave2-dependency-security-20261214
REPOSITORY: oasisbaklawa2006/oasis-trace

Concrete defect: Trace #56, head 4537791f0b7314e961f8d6486b89059233511707, residual nested esbuild 0.25 under lovable-tagger on main b8dbeda6a769d70f277c154e5f2be9ef0f9a8b76. Candidate upgrades lovable-tagger to 1.3.7 with esbuild 0.28.2; retain Vite 7.3.8/Vitest 4.1.12. Dependencies: current Trace main, strict lock/install, full CI/security, actual independent review. Stop at exact-head source-only certification, zero unresolved findings and CODEOWNER handoff. TRACE-POINT95-99 and CORE-TRACE-AUTHORITY release/device gates are unchanged.

## Buyer

ASM-ID: APPVERSE-BUYER-DEPSEC-01
THREAD-ID: buyer-wave2-dependency-security-20261214
REPOSITORY: oasisbaklawa2006/oasis-baklawa

Concrete defect: Buyer #105, head ca7b80b66003769b401ad81e1bf73c0add6245ec on main 660bc179ecd5ab373e432ad7e16324eb97c24444. Remaining query-string 7 CommonJS dependency on decode-uri-component 0.2.2 and CLI 13.6.9 dependency on fast-xml-parser 4.5.7. Dependencies: current Buyer main, verified registry metadata, strict npm installation, CJS/Metro/native CLI regressions, required CI/security and independent review. Preserve Expo 51, RN 0.74.5 and Navigation 6; no incompatible override or fabricated lockfile. Stop at exact-head source-only certification and CODEOWNER handoff. BUYER-APP-RECERT and all physical, provider and protected release gates are unchanged.

## Common boundaries

Only repository-local branches/PRs, source/tests/dependency resolution and normal PR CI/review. No merge/closure, auto-merge, protected deployment, hosted QA or Production access, secrets, Easebuzz, Figma, OTA, protected PRs or backend authority changes. Explicit routing does not replace independent human CODEOWNER approval or downstream release authorization. Return any cross-scope or upstream blocker to Mission Control. MERGED != CLEARED.
