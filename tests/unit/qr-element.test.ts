// @vitest-environment happy-dom
import jsQR from 'jsqr'
import { createElement } from 'react'
import { render } from '@testing-library/react'
import { PDFDocument } from 'pdf-lib'
import { readFileSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'
import { newBook, type Book, type FontId } from '../../src/core/model'
import { drawElement, newAssetCache, type DrawContext } from '../../src/core/pdf/draw'
import type { TraceEvent } from '../../src/core/pdf/export'
import { qrMatrix, qrRuns } from '../../src/core/qr'
import { qrLayout, type QrEl } from '../../src/core/qrCode'
import { mmToPt } from '../../src/core/units'
import { QrEl as QrView } from '../../src/ui/render/QrEl'

const LINK = 'https://example.com/abcde' // 25 bytes: version 2, 25 modules
const qr = (extra: Partial<QrEl> = {}): QrEl => ({ id: 'q', type: 'qr', box: { x: 20, y: 20, w: 30, h: 36 }, rotation: 0, url: LINK, caption: 'Scan to watch', ...extra })

const buf = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts = {
  caveat: buf('public/fonts/Caveat-VariableFont_wght.ttf'), kalam: buf('public/fonts/Kalam-Regular.ttf'),
  'special-elite': buf('public/fonts/SpecialElite-Regular.ttf'), 'patrick-hand': buf('public/fonts/PatrickHand-Regular.ttf'),
  shadows: buf('public/fonts/ShadowsIntoLight-Regular.ttf'), amatic: buf('public/fonts/AmaticSC-Bold.ttf'),
  playfair: buf('public/fonts/PlayfairDisplay-VariableFont_wght.ttf'), nunito: buf('public/fonts/Nunito-VariableFont_wght.ttf'),
} as Record<FontId, ArrayBuffer>

describe('qrLayout', () => {
  test('a 30 x 36 box of a version-2 link', () => {
    const n = qrMatrix(LINK)!.length
    expect(n).toBe(25)
    const l = qrLayout(qr())
    expect(l.card).toEqual({ x: 0, y: 0, w: 30, h: 36 })
    expect(l.module).toBeCloseTo(30 / 33, 10)
    expect(l.origin.x).toBeCloseTo(4 * (30 / 33), 10)
    expect(l.origin.y).toBeCloseTo(4 * (30 / 33), 10)
    expect(l.caption).toEqual({ x: 0, y: 30, w: 30, h: 6 })
  })
  test('without a caption there is no strip', () => {
    const l = qrLayout(qr({ caption: undefined, box: { x: 0, y: 0, w: 30, h: 30 } }))
    expect(l.caption).toBeNull()
    expect(l.card).toEqual({ x: 0, y: 0, w: 30, h: 30 })
  })
})

async function drawn(el: QrEl) {
  const book: Book = newBook('T', 'A')
  const doc = await PDFDocument.create()
  const page = doc.addPage([mmToPt(book.trim.w + 2 * book.bleed), mmToPt(book.trim.h + 2 * book.bleed)])
  const deps = { loadImage: async () => null, loadSticker: async () => null, fonts, trace: () => {} }
  const ctx: DrawContext = { doc, page, pageIndex: 0, book, deps, dpi: 300, quality: 0.8, cache: newAssetCache(), embedded: new Map() }
  await drawElement(ctx, el)
  return page.node.normalizedEntries().Contents.asArray()
    .map((ref) => Buffer.from((doc.context.lookup(ref) as unknown as { getUnencodedContents(): Uint8Array }).getUnencodedContents()).toString('latin1')).join('\n')
}

describe('the PDF', () => {
  test('is not mirrored: row 0 is drawn highest and the finders are top-left, top-right and bottom-left', async () => {
    const el = qr({ caption: undefined, box: { x: 20, y: 20, w: 33, h: 33 } }) // 33 mm: one module is 1 mm
    const content = await drawn(el)
    const { grid, at } = modulesOf(content)
    const m = qrMatrix(LINK)!
    // The path is in module units, y down from the code's top-left (pdf-lib flips it with a negative y scale), placed
    // where each run's rectangle used to be: the code's top-left corner, one module a mm.
    const { origin, module } = qrLayout(el)
    const h = mmToPt(el.box.h)
    expect(at.x).toBeCloseTo(mmToPt(origin.x), 6)
    expect(at.y).toBeCloseTo(h - mmToPt(origin.y), 6)
    expect(at.scale).toBeCloseTo(mmToPt(module), 6)
    expect(grid).toEqual(m) // module for module: row 0 at the top, column 0 at the left
    const n = m.length
    const finder = (r: number, c: number) => grid[r][c] && grid[r + 6][c + 6] && grid[r][c + 6] && grid[r + 6][c] && !grid[r + 1][c + 1] && grid[r + 2][c + 2]
    expect(finder(0, 0)).toBe(true)
    expect(finder(0, n - 7)).toBe(true)
    expect(finder(n - 7, 0)).toBe(true)
  })
  test('the drawn modules decode back to the link', async () => {
    const { grid } = modulesOf(await drawn(qr()))
    // Paint the drawn modules (y down) with a 4-module quiet zone, 8 px a module, and scan them.
    const px = 8, n = grid.length, side = (n + 8) * px
    const data = new Uint8ClampedArray(side * side * 4).fill(255)
    grid.forEach((row, y) => row.forEach((dark, x) => {
      if (!dark) return
      for (let dy = 0; dy < px; dy++) for (let dx = 0; dx < px; dx++) {
        const i = (((y + 4) * px + dy) * side + (x + 4) * px + dx) * 4
        data[i] = data[i + 1] = data[i + 2] = 0
      }
    }))
    expect(jsQR(data, side, side)?.data).toBe(LINK)
  })
  test('traces the code and draws the modules as one filled path, plus the card and the caption', async () => {
    const book: Book = newBook('T', 'A')
    const doc = await PDFDocument.create()
    const page = doc.addPage([mmToPt(book.trim.w + 2 * book.bleed), mmToPt(book.trim.h + 2 * book.bleed)])
    const events: TraceEvent[] = []
    const deps = { loadImage: async () => null, loadSticker: async () => null, fonts, trace: (e: TraceEvent) => events.push(e) }
    const ctx: DrawContext = { doc, page, pageIndex: 0, book, deps, dpi: 300, quality: 0.8, cache: newAssetCache(), embedded: new Map() }
    await drawElement(ctx, qr())
    expect(events).toContainEqual({ page: 0, type: 'qr', url: LINK, caption: 'Scan to watch' })
    expect(events).toContainEqual({ page: 0, type: 'text', text: 'Scan to watch' })
    const content = page.node.normalizedEntries().Contents.asArray()
      .map((ref) => Buffer.from((doc.context.lookup(ref) as unknown as { getUnencodedContents(): Uint8Array }).getUnencodedContents()).toString('latin1')).join('\n')
    // No rectangle operators (pdf-lib writes a rectangle as 0 0 m, l, l, l, h, f) and one subpath per run in the module path.
    expect(content).not.toMatch(/^0 0 m\n0 [\d.]+ l\n[\d.]+ [\d.]+ l\n[\d.]+ 0 l\nh\nf$/m)
    expect(modulesOf(content).subpaths).toBe(qrRuns(qrMatrix(LINK)!).length)
  })
})

/**
 * The module path in a drawn QR content stream: the filled block of whole-number `x y m` rectangles, its placement (translate and
 * scale) and the dark modules it covers, read back from its `x y m` … `h` run rectangles.
 */
function modulesOf(content: string) {
  const block = content.split('\nq\n').find((b) => /^\d+ \d+ m\n\d+ \d+ l\n/m.test(b))!
  const t = /^1 0 0 1 ([-\d.]+) ([-\d.]+) cm$/m.exec(block)!
  const sc = /^([\d.]+) 0 0 -([\d.]+) 0 0 cm$/m.exec(block)!
  const rects = [...block.matchAll(/^(\d+) (\d+) m\n(\d+) \d+ l\n\d+ (\d+) l\n\d+ \d+ l\nh$/gm)]
    .map((r) => ({ x: +r[1], y: +r[2], w: +r[3] - +r[1], h: +r[4] - +r[2] }))
  const n = qrMatrix(LINK)!.length
  const grid = Array.from({ length: n }, () => Array<boolean>(n).fill(false))
  for (const r of rects) { expect(r.h).toBe(1); for (let i = 0; i < r.w; i++) grid[r.y][r.x + i] = true }
  return { grid, subpaths: rects.length, at: { x: +t[1], y: +t[2], scale: +sc[1] } }
}

describe('the PDF modules as one shape', () => {
  test('drawQr fills every dark module with one path and no rectangles, so viewers show no seams between runs', async () => {
    const book: Book = newBook('T', 'A')
    const doc = await PDFDocument.create()
    const page = doc.addPage([mmToPt(book.trim.w + 2 * book.bleed), mmToPt(book.trim.h + 2 * book.bleed)])
    const rects = vi.spyOn(page, 'drawRectangle')
    const paths = vi.spyOn(page, 'drawSvgPath')
    const deps = { loadImage: async () => null, loadSticker: async () => null, fonts, trace: () => {} }
    const ctx: DrawContext = { doc, page, pageIndex: 0, book, deps, dpi: 300, quality: 0.8, cache: newAssetCache(), embedded: new Map() }
    await drawElement(ctx, qr())
    expect(rects).not.toHaveBeenCalled()
    const runs = qrRuns(qrMatrix(LINK)!).length
    const modules = paths.mock.calls.filter(([d]) => (d.match(/M/g) ?? []).length === runs)
    expect(modules).toHaveLength(1)
  })
})

describe('the editor view', () => {
  test('a white card with one path holding one M per run', () => {
    const { container } = render(createElement(QrView, { el: qr(), scale: 4 }))
    const card = container.querySelector('[data-testid="qr"]') as HTMLElement
    expect(card).toBeTruthy()
    expect(card.style.background).toMatch(/#fff|255, 255, 255/i)
    const paths = container.querySelectorAll('svg path')
    expect(paths).toHaveLength(1)
    const d = paths[0].getAttribute('d')!
    expect((d.match(/M/g) ?? []).length).toBe(qrRuns(qrMatrix(LINK)!).length)
    expect(container.textContent).toContain('Scan to watch')
  })
})
