import { describe, expect, test } from 'vitest'
import { filtersForAll, framesForAll, paperForAll } from '../../src/core/bookLook'
import type { MediaItem } from '../../src/core/media'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { applyStyle, setCoverDesign } from '../../src/core/look'
import { History } from '../../src/core/ops'
import { newBook, type Book, type Element } from '../../src/core/model'
import { CLOTH_COLOURS } from '../../src/core/style'

type PhotoEl = Extract<Element, { type: 'photo' }>
const p2 = (n: number) => String(n).padStart(2, '0')
function items(n: number): MediaItem[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-${p2(5 + Math.floor(i / 4))}T${p2(9 + (i % 4))}:00:00`,
    camera: 'cam', orientation: 1, width: 4000, height: 3000,
  }))
}
const its = items(8)
const start = (patch: Partial<Book> = {}): Book => ({
  ...newBook('Goa 2024', 'Atish'),
  photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id), ...patch,
})
const photosOf = (b: Book) => b.pages.flatMap((p) => p.elements.filter((e): e is PhotoEl => e.type === 'photo'))
const trip = (b: Book) => photosOf(b).filter((e) => e.role !== 'crew-face' && e.role !== 'cover-hero' && e.role !== 'back-photo' && !e.panorama)

describe('building with a pageLook', () => {
  test('build gives the pageLook papers, frame and filter; hero pages keep photo paper', () => {
    const b = autoLayout(start({ pageLook: { papers: { content: { background: 'dotted', paperColor: '#eeeeee' }, notes: { background: 'grid' } }, frame: 'round', filter: 'sepia' } }), its)
    const content = b.pages.filter((p) => p.kind === 'content')
    expect(content.length).toBeGreaterThan(0)
    for (const p of content) { expect(p.background).toBe('dotted'); expect(p.paperColor).toBe('#eeeeee') }
    for (const p of b.pages.filter((q) => q.kind === 'notes')) expect(p.background).toBe('grid')
    expect(trip(b).length).toBeGreaterThan(0)
    for (const e of trip(b)) { expect(e.frame).toBe('round'); expect(e.filter).toBe('sepia') }
    const hero = b.pages.find((p) => p.bgPhotoId)
    if (hero) expect(hero.background).toBe('photo')
  })
  test('rebuild after edits brings back the pageLook papers and frame', () => {
    const built = autoLayout(start({ pageLook: { papers: { content: { background: 'dotted' } }, frame: 'round' } }), its)
    const edited: Book = { ...built, pages: built.pages.map((p) => (p.kind === 'content' ? { ...p, background: 'plain' as const } : p)) }
    const again = autoLayout(edited, its)
    for (const p of again.pages.filter((q) => q.kind === 'content')) expect(p.background).toBe('dotted')
    for (const e of trip(again)) expect(e.frame).toBe('round')
  })
  test('build takes the cloth colour from book.cover.clothColor; an older book without it still uses the old cover page', () => {
    const b = autoLayout(start({ cover: { design: 'cloth', clothColor: CLOTH_COLOURS.navy } }), its)
    expect(b.pages[0].paperColor).toBe(CLOTH_COLOURS.navy)
    const old = autoLayout(start({ cover: { design: 'cloth' }, pages: [{ id: 'c', kind: 'cover', background: 'cloth', paperColor: CLOTH_COLOURS.burgundy, elements: [] }] }), its)
    expect(old.pages[0].paperColor).toBe(CLOTH_COLOURS.burgundy)
  })
  test('a book without pageLook builds exactly as before', () => {
    const b = autoLayout(start(), its)
    expect(b.pageLook).toBeUndefined()
  })
})

describe('applyStyle and pageLook', () => {
  test('applyStyle clears pageLook.papers but keeps frame and filter', () => {
    const b = autoLayout(start({ pageLook: { papers: { content: { background: 'dotted' } }, frame: 'round', filter: 'sepia' } }), its)
    const out = applyStyle(b.theme === 'vintage' ? 'minimal' : 'vintage')(b)
    expect(out.pageLook).toEqual({ frame: 'round', filter: 'sepia' })
    const only = applyStyle('vintage')({ ...autoLayout(start({ theme: 'minimal', pageLook: { papers: { content: { background: 'dotted' } } } }), its) })
    expect(only.pageLook).toBeUndefined()
  })
  test('setCoverDesign records clothColor still', () => {
    const b = setCoverDesign('cloth', { clothColor: CLOTH_COLOURS.navy })(autoLayout(start(), its))
    expect(b.cover?.clothColor).toBe(CLOTH_COLOURS.navy)
  })
})

describe('combined ops', () => {
  const built = () => autoLayout(start(), its)
  test('framesForAll / filtersForAll / paperForAll record in pageLook in one Op', () => {
    const h = new History(built())
    h.apply(framesForAll('round'))
    h.apply(filtersForAll(null))
    h.apply(paperForAll('content', { background: 'dotted', paperColor: '#eeeeee' }))
    const b = h.current
    expect(b.pageLook).toEqual({ frame: 'round', filter: null, papers: { content: { background: 'dotted', paperColor: '#eeeeee' } } })
    expect(photosOf(b).filter((e) => e.role !== 'crew-face').every((e) => e.panorama || e.frame === 'round')).toBe(true)
    h.undo()
    expect(h.current.pageLook?.papers).toBeUndefined()
    expect(h.current.pageLook?.frame).toBe('round')
    h.undo(); h.undo()
    expect(h.current.pageLook).toBeUndefined()
  })
  test('photo paper records nothing, and a non-look kind is only applied', () => {
    const b0 = built()
    const b1 = paperForAll('content', { background: 'photo', bgPhotoId: 'p0', bgFade: 0.5 })(b0)
    expect(b1.pageLook).toBeUndefined()
    expect(b1.pages.filter((p) => p.kind === 'content').every((p) => p.bgPhotoId === 'p0')).toBe(true)
    const b2 = paperForAll('cover', { background: 'kraft' })(b0)
    expect(b2.pageLook).toBeUndefined()
    expect(b2.pages[0].background).toBe('kraft')
  })
})
