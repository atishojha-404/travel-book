import { describe, expect, it } from 'vitest'
import { groupSpreads, qrLinks, spreadFileNames } from '../../src/core/share/spreads'
import { newBook, type Element, type Page, type PageKind } from '../../src/core/model'

const page = (kind: PageKind, elements: Element[] = []): Page => ({ id: Math.random().toString(36), kind, background: 'plain', elements })
const book = (pages: Page[]) => ({ ...newBook('T', ''), trim: { w: 150, h: 200, preset: 'x' }, pages })
const eight = () => [page('cover'), ...Array.from({ length: 6 }, () => page('notes')), page('back')]

describe('groupSpreads', () => {
  it('groups an 8-page book', () => {
    const s = groupSpreads(eight())
    expect(s.map((x) => x.pages)).toEqual([[0], [1, 2], [3, 4], [5, 6], [7]])
    expect(s.map((x) => x.label)).toEqual(['Cover', 'Pages 2–3', 'Pages 4–5', 'Pages 6–7', 'Back cover'])
    expect(spreadFileNames(s)).toEqual(['01 Cover.jpg', '02 Pages 2-3.jpg', '03 Pages 4-5.jpg', '04 Pages 6-7.jpg', '05 Back cover.jpg'])
  })
  it('handles 1, 2 and 6 pages', () => {
    expect(groupSpreads([page('cover')]).map((x) => [x.pages, x.label])).toEqual([[[0], 'Cover']])
    expect(groupSpreads([page('cover'), page('notes')]).map((x) => [x.pages, x.label])).toEqual([[[0], 'Cover'], [[1], 'Page 2']])
    const six = [page('cover'), ...Array.from({ length: 5 }, () => page('notes'))]
    const s = groupSpreads(six)
    expect(s[s.length - 1]).toMatchObject({ pages: [5], label: 'Page 6', fileLabel: 'Page 6' })
    expect(groupSpreads([page('notes')])[0].label).toBe('Page 1')
    expect(groupSpreads([])).toEqual([])
  })
  it('uses three digits from 100 files', () => {
    const pages = [page('cover'), ...Array.from({ length: 198 }, () => page('notes'))]
    const names = spreadFileNames(groupSpreads(pages))
    expect(names).toHaveLength(100)
    expect(names[0]).toBe('001 Cover.jpg')
    expect(names[99]).toMatch(/^100 /)
  })
})

describe('qrLinks', () => {
  const qr = (box: { x: number; y: number; w: number; h: number }, rotation = 0, url = 'https://example.com/a'): Element =>
    ({ id: 'q', type: 'qr', box, rotation, url })
  it('gives percentages of the spread', () => {
    const pages = [page('cover'), page('notes'), page('notes', [qr({ x: 10, y: 20, w: 30, h: 36 })])]
    const [l] = qrLinks(book(pages), pages, groupSpreads(pages)[1])
    expect(l.url).toBe('https://example.com/a')
    expect(l.left).toBeCloseTo(50 + (10 / 300) * 100)
    expect(l.top).toBeCloseTo(10)
    expect(l.width).toBeCloseTo(10)
    expect(l.height).toBeCloseTo(18)
  })
  it('uses the rotated bounds', () => {
    const pages = [page('cover', [qr({ x: 10, y: 10, w: 40, h: 20 }, 90)])]
    const [l] = qrLinks(book(pages), pages, groupSpreads(pages)[0])
    expect(l.width).toBeCloseTo((20 / 150) * 100)
    expect(l.height).toBeCloseTo((40 / 200) * 100)
  })
  it('clamps a code partly outside the trim', () => {
    const pages = [page('cover', [qr({ x: 140, y: -10, w: 30, h: 30 })])]
    const [l] = qrLinks(book(pages), pages, groupSpreads(pages)[0])
    expect(l.left).toBeCloseTo((140 / 150) * 100)
    expect(l.width).toBeCloseTo((10 / 150) * 100)
    expect(l.top).toBe(0)
    expect(l.height).toBeCloseTo((20 / 200) * 100)
  })
  it('leaves out bad urls and pages without codes', () => {
    const pages = [page('cover', [qr({ x: 1, y: 1, w: 10, h: 10 }, 0, 'javascript:alert(1)')]), page('notes')]
    const b = book(pages)
    const s = groupSpreads(pages)
    expect(qrLinks(b, pages, s[0])).toEqual([])
    expect(qrLinks(b, pages, s[1])).toEqual([])
  })
})
