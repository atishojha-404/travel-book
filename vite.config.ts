import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// base './' so the build works under a GitHub Pages sub-path.
export default defineConfig({
  base: './',
  plugins: [react()],
  // ES-module workers so the thumbnail worker can lazy-load the HEIC decoder (code splitting).
  worker: { format: 'es' },
  // harfbuzzjs initialises its WASM with a top-level await (ES2022) and finds harfbuzz.wasm next to
  // itself via import.meta.url, so it is served as is in dev rather than pre-bundled.
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['harfbuzzjs'], esbuildOptions: { target: 'es2022' } },
  test: { include: ['tests/unit/**/*.test.{ts,tsx}'] },
})
