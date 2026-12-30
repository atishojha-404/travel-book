// Makes the picture shown where the site's link is shared, from the landing page itself: `npm run build`, then
// `npm run make-preview`. Needs Playwright's Chromium (npx playwright install chromium).
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import sharp from 'sharp'
import { preview } from 'vite'

const site = await preview({ preview: { port: 0 } }), browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' })
  await page.goto(site.resolvedUrls!.local[0])
  await page.getByTestId('landing').waitFor()
  // Only the name, the promise and the book: nobody can press a button in a picture.
  await page.addStyleTag({ content: '.tb-land__top button, .tb-land__words button, .tb-land__safe { display: none !important }' })
  await page.waitForLoadState('networkidle'); await page.evaluate(() => document.fonts.ready.then(() => {}))
  await sharp(await page.screenshot()).png({ palette: true, colours: 128, compressionLevel: 9 }).toFile(fileURLToPath(new URL('../public/preview.png', import.meta.url)))
} finally { await browser.close(); await site.close() }
