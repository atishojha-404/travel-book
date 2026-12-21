import { describe, expect, it } from 'vitest'
import { FLIPBOOK_CSP, flipbookParts } from '../../src/core/share/flipbook'

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5])
const html = async (title: string, links: { url: string; left: number; top: number; width: number; height: number }[] = [], ratio = 0.7) =>
  new Blob(flipbookParts(title, [
    { label: 'Cover', jpeg, single: true, links },
    { label: 'Pages 2–3', jpeg, single: false, links: [] },
  ], 4, ratio)).text()

describe('flipbookParts', () => {
  it('has the exact CSP and an escaped title', async () => {
    const h = await html('A <b> & "c"')
    expect(FLIPBOOK_CSP).toBe("default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'")
    expect(h).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">`)
    expect(h).toContain('<title>A &lt;b&gt; &amp; &quot;c&quot;</title>')
    expect(h).not.toContain('<b>')
  })
  it('lists every spread as an image with its label as alt', async () => {
    const h = await html('T')
    expect(h.match(/<img /g)).toHaveLength(2)
    expect(h.match(/src="data:image\/jpeg;base64,/g)).toHaveLength(2)
    expect(h).toContain('alt="Cover"')
    expect(h).toContain('alt="Pages 2–3"')
    expect(h).toContain('/9j/4A') // base64 of the jpeg start
    expect(h).toContain('Pages 2–3 of 4')
  })
  it('escapes link hrefs', async () => {
    const h = await html('T', [{ url: 'https://e.com/?a="x"<y>&z', left: 1, top: 2, width: 3, height: 4 }])
    expect(h).toContain('href="https://e.com/?a=&quot;x&quot;&lt;y&gt;&amp;z"')
    expect(h.match(/<a /g)).toHaveLength(1)
    expect(h.match(/<a [^>]*rel="noopener noreferrer"[^>]*target="_blank"|<a [^>]*target="_blank"[^>]*rel="noopener noreferrer"/g)).toHaveLength(1)
    expect(h).not.toContain('"x"<y>')
  })
  it('has no external references besides link hrefs', async () => {
    const h = await html('T', [{ url: 'https://e.com/x', left: 1, top: 2, width: 3, height: 4 }])
    const without = h.replace(/href="https:\/\/e\.com\/x"/g, '')
    expect(without).not.toMatch(/https?:\/\//)
    expect(h).not.toMatch(/<link|<iframe|src="http/)
    expect(h).not.toContain('innerHTML')
  })
  it('stacks every spread in the markup without the script', async () => {
    const h = await html('T')
    const body = h.slice(h.indexOf('<body'), h.indexOf('<script'))
    expect(body.match(/class="spread/g)).toHaveLength(2)
    expect(body).toContain('class="spread single"')
  })
  it.each([[148 / 210, '0.7048'], [1, '1'], [210 / 148, '1.4189']])('carries the page ratio %#', async (r, text) => {
    expect(await html('T', [], r)).toContain(`<html lang="en" style="--pr:${text}">`)
  })
  it('ignores modified arrow keys and pinches in the script', async () => {
    const h = await html('T')
    expect(h).toContain('e.altKey || e.ctrlKey || e.metaKey')
    expect(h).toContain('multi')
    expect(h).toContain('100dvh')
  })
})
