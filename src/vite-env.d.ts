/// <reference types="vite/client" />

// Inlined by vite.config.ts `define` (Amplify Gen 3 backend URL and publishable key; empty = no backend).
interface ImportMetaEnv {
  readonly AMPLIFY_BACKEND_URL: string;
  readonly AMPLIFY_BACKEND_PUBLISHABLE_KEY: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
