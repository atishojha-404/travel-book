import { defineConfig, devices } from '@playwright/test'

// e2e runs against the production build (vite preview) so bundling of the worker and the
// lazily loaded HEIC WASM is exercised exactly as it ships.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', testIgnore: /subpath/, use: { ...devices['Desktop Chrome'] } },
    // The same build as GitHub Pages serves it: under /travel-book/ rather than at the root.
    { name: 'subpath', testMatch: /full\.spec\.ts/, use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4174/travel-book/' } },
  ],
  webServer: [
    {
      command: 'npm run build && npm run preview -- --port 4173 --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'npx vite build --outDir dist-subpath && npx vite preview --outDir dist-subpath --port 4174 --strictPort',
      url: 'http://localhost:4174/travel-book/',
      env: { VITE_BASE: '/travel-book/' },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
