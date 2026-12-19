import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Local stack fallback for the dev server only (`vite` started without `aws amplifygen3 local run`,
// such as the :5180 server, which the local backend trusts through trustedOrigins). A production
// build never falls back: it gets AMPLIFY_BACKEND_URL / _PUBLISHABLE_KEY from the deployment.
function localStack(): { url: string; key: string } {
  try {
    const cfg = JSON.parse(readFileSync(new URL('./amplify.local.json', import.meta.url), 'utf8')) as {
      local?: { endpoint?: unknown }
    }
    const url = typeof cfg.local?.endpoint === 'string' ? cfg.local.endpoint : ''
    return { url, key: url ? 'hpk_v1.local' : '' }
  } catch {
    return { url: '', key: '' }
  }
}

export default defineConfig(({ command }) => {
  let url = process.env.AMPLIFY_BACKEND_URL ?? ''
  let key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? ''
  if (command === 'serve' && !process.env.AMPLIFY_BACKEND_URL) ({ url, key } = localStack())
  return {
    plugins: [react(), tailwindcss()],
    // Backend URL and publishable key inlined for the browser client (Backend Rule 5: client-safe values only).
    define: {
      'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(url),
      'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(key),
    },
    // manifest: read by scripts/bundle-budget.test.ts (D-19)
    build: { manifest: true },
    // ES workers so the speech worker can code-split its own dependencies
    worker: { format: 'es' },
  }
})
