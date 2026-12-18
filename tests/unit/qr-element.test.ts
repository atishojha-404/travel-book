// @vitest-environment happy-dom
import { createElement } from 'react'
import { render } from '@testing-library/react'
import { PDFDocument } from 'pdf-lib'
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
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
    const content = await drawn(qr({ caption: undefined, box: { x: 20, y: 20, w: 33, h: 33 } })) // 33 mm: one module is 1 mm
    // Each run is a q block: ink, then a translate to its bottom-left corner, then the rectangle from 0 0.
    const rects = [...content.matchAll(/^1 0 0 1 ([\d.]+) ([\d.]+) cm\n1 0 0 1 0 0 cm\n1 0 0 1 0 0 cm\n0 0 m\n0 [\d.]+ l\n([\d.]+) [\d.]+ l/gm)]
      .map((m) => ({ x: +m[1], y: +m[2], w: +m[3] }))
    const m = qrMatrix(LINK)!
    expect(rects).toHaveLength(qrRuns(m).length)
    const mod = mmToPt(1)
    const x0 = Math.min(...rects.map((r) => r.x)), yTop = Math.max(...rects.map((r) => r.y))
    const back = m.map((row) => row.map(() => false))
    for (const r of rects) {
      const row = Math.round((yTop - r.y) / mod), col = Math.round((r.x - x0) / mod)
      for (let i = 0; i < Math.round(r.w / mod); i++) back[row][col + i] = true
    }
    expect(back).toEqual(m) // module for module: row 0 at the top, column 0 at the left
    const n = m.length
    const finder = (r: number, c: number) => back[r][c] && back[r + 6][c + 6] && back[r][c + 6] && back[r + 6][c] && !back[r + 1][c + 1] && back[r + 2][c + 2]
    expect(finder(0, 0)).toBe(true)
    expect(finder(0, n - 7)).toBe(true)
    expect(finder(n - 7, 0)).toBe(true)
  })
  test('traces the code and draws one rectangle per run, plus the card and the caption', async () => {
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
    // pdf-lib writes a rectangle as m, l, l, l, h, f: one per run (the card is a curved path, the caption glyph paths)
    expect((content.match(/^0 0 m\n0 [\d.]+ l\n[\d.]+ [\d.]+ l\n[\d.]+ 0 l\nh\nf$/gm) ?? []).length).toBe(qrRuns(qrMatrix(LINK)!).length)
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
