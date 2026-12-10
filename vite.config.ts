import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// base './' so the build works under a GitHub Pages sub-path.
export default defineConfig({
  base: './',
  plugins: [react()],
  // ES-module workers so the thumbnail worker can lazy-load the HEIC decoder (code splitting).
  worker: { format: 'es' },
  test: { include: ['tests/unit/**/*.test.{ts,tsx}'] },
})
