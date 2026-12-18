import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // manifest: read by scripts/bundle-budget.test.ts (D-19)
  build: { manifest: true },
  // ES workers so the speech worker can code-split its own dependencies
  worker: { format: 'es' },
})
