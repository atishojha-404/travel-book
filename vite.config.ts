import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// base './' (relative) works at the site root and under a GitHub Pages sub-path alike; VITE_BASE can
// override it (the Pages workflow sets /<repo>/) and the sub-path e2e uses it.
export default defineConfig({
  base: process.env.VITE_BASE || './',
  plugins: [react()],
  // ES-module workers so the thumbnail worker can lazy-load the HEIC decoder (code splitting).
  worker: { format: 'es' },
  // harfbuzzjs initialises its WASM with a top-level await (ES2022) and finds harfbuzz.wasm next to
  // itself via import.meta.url, so it is served as is in dev rather than pre-bundled.
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['harfbuzzjs'], esbuildOptions: { target: 'es2022' } },
  // unstubGlobals: a vi.stubGlobal in one test file never leaks into the next test.
  test: { include: ['tests/unit/**/*.test.{ts,tsx}'], unstubGlobals: true },
})
