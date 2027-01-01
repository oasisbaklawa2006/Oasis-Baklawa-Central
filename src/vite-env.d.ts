/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_B2B_PORTAL_URL?: string;
}

/** Set by vite.config.ts: true only in the live deployment build. */
declare const __LIVE_DEPLOYMENT__: boolean;
