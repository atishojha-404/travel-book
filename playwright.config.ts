import { defineConfig, devices } from '@playwright/test'

// Another copy of the project may be testing on the usual ports, and its build would be tested instead: E2E_PORT sets
// the first of the two.
const PORT = Number(process.env.E2E_PORT) || 4173
const SUBPATH_PORT = PORT + 1

// e2e runs against the production build (vite preview) so bundling of the worker and the
// lazily loaded HEIC WASM is exercised exactly as it ships.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  reporter: 'list',
  // Without the worker, which would load the whole app beside each test; offline.spec.ts is about it, with its own server.
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', serviceWorkers: 'block',
    // As someone who has used the app: they get the start screen. landing.spec.ts is about those who have not.
    storageState: { cookies: [], origins: [PORT, SUBPATH_PORT].map((p) => ({ origin: `http://localhost:${p}`, localStorage: [{ name: 'travel-book-started', value: '1' }] })) } },
  projects: [
    { name: 'chromium', testIgnore: /offline\.spec/, use: { ...devices['Desktop Chrome'] } },
    // The same build as GitHub Pages serves it: under /travel-book/ rather than at the root.
    { name: 'subpath', testMatch: /full\.spec\.ts/, use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${SUBPATH_PORT}/travel-book/` } },
    { name: 'offline', testMatch: /offline\.spec\.ts/, use: { ...devices['Desktop Chrome'], serviceWorkers: 'allow' } },
  ],
  webServer: [
    {
      command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npx vite build --outDir dist-subpath && npx vite preview --outDir dist-subpath --port ${SUBPATH_PORT} --strictPort`,
      url: `http://localhost:${SUBPATH_PORT}/travel-book/`,
      env: { VITE_BASE: '/travel-book/' },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
