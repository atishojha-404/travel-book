// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type Element, type FontId, type PieceEl as Piece, type StyleId } from '../../src/core/model'
import { PIECE_SIZE, pieceParts, type Part } from '../../src/core/pieces'
import { fitSlot, type PieceFonts } from '../../src/core/pieceText'
import { STYLES } from '../../src/core/styles'
import { PageView } from '../../src/ui/render/PageView'
import { resetPieceFonts } from '../../src/ui/render/pieceFonts'

// The font loader the editor shares with the export: reads the bundled files from disk, and can be held back.
const files = vi.hoisted(() => ({ gate: null as Promise<void> | null }))
const FILE: Partial<Record<FontId, string>> = {
  caveat: 'Caveat-VariableFont_wght.ttf', kalam: 'Kalam-Regular.ttf',
  playfair: 'PlayfairDisplay-VariableFont_wght.ttf', nunito: 'Nunito-VariableFont_wght.ttf',
}
const bytes = (id: FontId): ArrayBuffer => {
  const b = readFileSync(`public/fonts/${FILE[id]}`)
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}
vi.mock('../../src/platform/exportDeps', () => ({
  loadFont: vi.fn(async (id: FontId) => {
    if (files.gate) await files.gate
    return bytes(id)
  }),
}))
const { loadFont } = await import('../../src/platform/exportDeps')

beforeEach(() => { resetPieceFonts(); files.gate = null; vi.mocked(loadFont).mockClear() })
afterEach(cleanup)

const boarding: Piece = {
  id: 'bp', type: 'piece', kind: 'boarding', rotation: 0, color: '#2a8c82',
  box: { x: 10, y: 20, w: PIECE_SIZE.boarding.w, h: PIECE_SIZE.boarding.h },
  fields: { from: 'KTM', to: 'PKR', flight: 'YT 671', seat: '12A', date: '3 Nov', name: 'Atish' },
}

function bookWith(elements: Element[], theme: StyleId = 'diary'): Book {
  return { ...newBook('T', 'A'), theme, pages: [{ id: 'p1', kind: 'content', background: 'lined', elements }] }
}

const show = (book: Book) => render(<PageView page={book.pages[0]} book={book} scale={2} />)

describe('PieceEl', () => {
  it('draws a boarding pass as an svg in mm: the accent band and the plane icon', () => {
    const { container } = show(bookWith([boarding]))
    const svg = container.querySelector('[data-type="piece"] svg') as SVGSVGElement
    expect(svg).toBeTruthy()
    // It fills its element box (so a resize preview stretches it); the aspect is locked, so 'meet' scales exactly.
    expect(svg.getAttribute('width')).toBe('100%')
    expect(svg.getAttribute('height')).toBe('100%')
    expect(svg.style.position).toBe('absolute')
    expect(svg.style.inset).toMatch(/^0(px)?$/)
    const box = svg.closest('[data-type="piece"]') as HTMLElement // the element box, past the trim-clip wrapper
    expect(box.style.width).toBe(`${PIECE_SIZE.boarding.w * 2}px`)
    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${PIECE_SIZE.boarding.w} ${PIECE_SIZE.boarding.h}`)
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.style.pointerEvents).toBe('none')
    const filled = Array.from(svg.querySelectorAll('path, rect')).map((n) => n.getAttribute('fill'))
    expect(filled).toContain('#2a8c82')
    const img = svg.querySelector('image')!
    expect(img.getAttribute('href')).toMatch(/2708\.svg$/)
    expect(img.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet')
  })

  it('draws no text before the fonts arrive', async () => {
    let open!: () => void
    files.gate = new Promise((r) => { open = r })
    const { container } = show(bookWith([boarding]))
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    expect(container.querySelectorAll('[data-font]')).toHaveLength(0)
    expect(container.querySelectorAll('path[data-slot]')).toHaveLength(0)
    expect(container.querySelector('image')).toBeTruthy() // shapes and icons already drawn
    open()
    await waitFor(() => expect(container.querySelectorAll('path[data-slot="from"]').length).toBeGreaterThan(0))
  })

  it('once fonts load, each line is the path fitSlot gives the PDF, placed by its formula', async () => {
    const { container } = show(bookWith([boarding]))
    await waitFor(() => expect(container.querySelectorAll('path[data-slot="from"]').length).toBeGreaterThan(0))
    const fonts: PieceFonts = { caveat: bytes('caveat'), kalam: bytes('kalam') }
    const slot = pieceParts(boarding, 'diary').find((p): p is Extract<Part, { shape: 'slot' }> => p.shape === 'slot' && p.key === 'from')!
    const fit = fitSlot(slot, fonts)!
    const paths = Array.from(container.querySelectorAll('path[data-slot="from"]'))
    expect(paths).toHaveLength(fit.lines.length)
    paths.forEach((p, i) => expect(p.getAttribute('d')).toBe(fit.lines[i].d))
    const tx = slot.box.x * (72 / 25.4) + fit.lines[0].x
    const ty = (slot.box.y + fit.top) * (72 / 25.4) + fit.baselinePt
    const m = /scale\(([\d.e-]+)\) translate\(([\d.e-]+) ([\d.e-]+)\)/.exec(paths[0].getAttribute('transform')!)!
    expect(Number(m[1])).toBeCloseTo(25.4 / 72, 9)
    expect(Number(m[2])).toBeCloseTo(tx, 6)
    expect(Number(m[3])).toBeCloseTo(ty, 6)
    // labels are drawn too, without a field key
    expect(container.querySelectorAll('g[data-font]').length).toBe(pieceParts(boarding, 'diary').filter((p) => p.shape === 'slot').length)
  })

  it('loads only the style fonts and Kalam, once for the session', async () => {
    const { container } = show(bookWith([boarding, { ...boarding, id: 'bp2' }], 'minimal'))
    await waitFor(() => expect(container.querySelectorAll('path[data-slot="from"]').length).toBe(2))
    const ids = vi.mocked(loadFont).mock.calls.map((c) => c[0]).sort()
    expect(ids).toEqual(['kalam', 'nunito', 'playfair'])
  })

  it('minimal style: slots use its heading and body fonts', async () => {
    expect([STYLES.minimal.headingFont, STYLES.minimal.bodyFont].sort()).toEqual(['nunito', 'playfair'])
    const { container } = show(bookWith([boarding], 'minimal'))
    await waitFor(() => expect(container.querySelectorAll('g[data-font]').length).toBeGreaterThan(0))
    const used = new Set(Array.from(container.querySelectorAll('g[data-font]')).map((g) => g.getAttribute('data-font')))
    expect([...used].sort()).toEqual(['nunito', 'playfair'])
  })

  it('a book with no pieces never calls the font loader', async () => {
    show(bookWith([{ id: 't', type: 'tape', box: { x: 10, y: 20, w: 30, h: 8 }, rotation: 0, color: '#f4d03f' }]))
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    expect(loadFont).not.toHaveBeenCalled()
  })
})
