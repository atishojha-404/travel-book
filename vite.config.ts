import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { offlineRelease } from './scripts/offline-release.ts'

// The README's privacy promise, enforced by the browser: the app may load only its own files (plus data:
// and blob: URLs it makes itself). 'wasm-unsafe-eval' lets libheif and HarfBuzz compile their WebAssembly.
// Build only: the dev server injects inline scripts for hot reload.
export const CSP = [
  "default-src 'self'",
  "connect-src 'self' data: blob:",
  "img-src 'self' data: blob:",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ')

const contentSecurityPolicy = (): Plugin => ({
  name: 'travel-book-csp',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
})

/** Sites that show a shared link want full addresses. SITE_URL is where the site is published, with a slash at the end. */
const SITE_URL = process.env.SITE_URL || 'https://atishojha-404.github.io/travel-book/'
const siteUrl = (): Plugin => ({ name: 'travel-book-site-url', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', SITE_URL) })

// base './' (relative) works at the site root and under a GitHub Pages sub-path alike; VITE_BASE can
// override it (the Pages workflow sets /<repo>/) and the sub-path e2e uses it.
export default defineConfig({
  base: process.env.VITE_BASE || './',
  plugins: [react(), contentSecurityPolicy(), siteUrl(), offlineRelease()],
  // ES-module workers so the thumbnail worker can lazy-load the HEIC decoder (code splitting).
  worker: { format: 'es' },
  // harfbuzzjs initialises its WASM with a top-level await (ES2022) and finds harfbuzz.wasm next to
  // itself via import.meta.url, so it is served as is in dev rather than pre-bundled.
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['harfbuzzjs'], esbuildOptions: { target: 'es2022' } },
  // unstubGlobals: a vi.stubGlobal in one test file never leaks into the next test.
  // Some tests lay out hundreds of books, which can pass the usual 5 s on a slow or busy computer such as GitHub's.
  test: { include: ['tests/unit/**/*.test.{ts,tsx}'], unstubGlobals: true, testTimeout: 30_000 },
})
