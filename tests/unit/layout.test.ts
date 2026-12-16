import { describe, expect, test } from 'vitest'
import { newBook, type Book, type CrewMember, type Element, type Page } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import { safeBox } from '../../src/core/units'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { DEDICATION_NOTE_MAX, estimateTextHeightMm, layoutCrewPage, layoutDedicationPage, rotatedBounds } from '../../src/core/layout/diary'
import { padToMultipleOf4, pageSide } from '../../src/core/layout/spreads'
import { CREAM, INK_BLUE } from '../../src/core/style'
import { FONT_SCALE, pickTapeColor } from '../../src/core/styles'

const p2 = (n: number) => String(n).padStart(2, '0')

function items(n: number, perDay = 4): MediaItem[] {
  return Array.from({ length: n }, (_, i) => {
    const day = Math.floor(i / perDay)
    return {
      id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const,
      takenAt: `2024-11-${p2(5 + day)}T${p2(9 + (i % perDay))}:00:00`,
      camera: 'cam', orientation: i % 5 === 4 ? 6 : 1, width: i % 2 ? 4000 : 3000, height: i % 2 ? 3000 : 4000,
    }
  })
}
function bookWith(n: number, preset = '8in'): Book {
  const b = newBook('Goa 2024', 'Atish')
  const its = items(n)
  return { ...b, trim: preset === 'A5' ? { w: 148, h: 210, preset } : b.trim, photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id) }
}
const member = (i: number, extra: Partial<CrewMember> = {}): CrewMember => ({ id: `m${i}`, name: `Person ${i}`, nickname: `Nick ${i}`, facePhotoId: 'p0', ...extra })
const photos = (pages: Page[]) => pages.flatMap((p) => p.elements.filter((e): e is Extract<Element, { type: 'photo' }> => e.type === 'photo' && e.role === undefined))
const inside = (b: { x: number; y: number; w: number; h: number }, s: { x: number; y: number; w: number; h: number }) =>
  b.x >= s.x - 1e-6 && b.y >= s.y - 1e-6 && b.x + b.w <= s.x + s.w + 1e-6 && b.y + b.h <= s.y + s.h + 1e-6

describe('spreads', () => {
  test('page 1 is right', () => { expect(pageSide(0)).toBe('right'); expect(pageSide(1)).toBe('left'); expect(pageSide(2)).toBe('right') })
  test('padToMultipleOf4 inserts notes before back', () => {
    const mk = (kind: Page['kind']): Page => ({ id: kind + Math.random(), kind, background: 'lined', elements: [] })
    const out = padToMultipleOf4([mk('cover'), mk('crew'), mk('dedication'), mk('content'), mk('content'), mk('back')])
    expect(out.length).toBe(8)
    expect(out.map((p) => p.kind).slice(-3)).toEqual(['notes', 'notes', 'back'])
    expect(padToMultipleOf4(out).length).toBe(8)
  })
})

describe('rotatedBounds', () => {
  test('0 deg is identity, 90 deg swaps w/h about centre', () => {
    expect(rotatedBounds({ x: 1, y: 2, w: 10, h: 4 }, 0)).toEqual({ x: 1, y: 2, w: 10, h: 4 })
    const r = rotatedBounds({ x: 0, y: 0, w: 10, h: 4 }, 90)
    expect(r.w).toBeCloseTo(4); expect(r.h).toBeCloseTo(10); expect(r.x).toBeCloseTo(3); expect(r.y).toBeCloseTo(-3)
  })
})

describe('autoLayout', () => {
  test('20-photo trip pads to multiple of 4', () => expect(autoLayout(bookWith(20), items(20)).pages.length % 4).toBe(0))
  test('starts cover, crew, dedication; ends back', () => {
    const k = autoLayout(bookWith(30), items(30)).pages.map((p) => p.kind)
    expect(k.slice(0, 3)).toEqual(['cover', 'crew', 'dedication']); expect(k.at(-1)).toBe('back')
  })
  test('all elements on every page kind inside safe box (rotated bounds)', () => {
    const presets: Record<string, Book['trim']> = {
      '8in': { w: 203.2, h: 203.2, preset: '8in' }, A5: { w: 148, h: 210, preset: 'A5' }, 'A4-landscape': { w: 297, h: 210, preset: 'A4-landscape' },
    }
    const long = 'Lorem ipsum dolor sit amet. '.repeat(15).slice(0, 400)
    const kinds = new Set<string>()
    for (const [name, trim] of Object.entries(presets)) {
      const base = { ...bookWith(30), trim }
      const check = (label: string, book: Book, pg: Page, i: number) => {
        const s = safeBox(book, pageSide(i))
        for (const e of pg.elements) expect(inside(rotatedBounds(e.box, e.rotation), s), `${name} ${label} ${e.type}`).toBe(true)
      }
      const laid = autoLayout(base, items(30))
      laid.pages.forEach((pg, i) => { kinds.add(pg.kind); check(`page ${i} ${pg.kind}`, laid, pg, i) })
      for (const n of [1, 7, 16, 20]) {
        const b = { ...base, crew: Array.from({ length: n }, (_, i) => member(i)) }
        check(`crew ${n}`, b, layoutCrewPage(b), 1)
        const full = autoLayout(b, items(30))
        full.pages.forEach((pg, i) => check(`crew ${n} full page ${i}`, full, pg, i))
      }
      check('dedication null', base, layoutDedicationPage(base, null), 2)
      check('dedication member', base, layoutDedicationPage(base, member(1)), 2)
      check('dedication long note', base, layoutDedicationPage(base, member(1, { note: long })), 2)
    }
    expect([...kinds].sort()).toEqual(['back', 'content', 'cover', 'crew', 'dedication', 'notes'])
  })
  test('day heading text', () => {
    const book = autoLayout(bookWith(10), items(10))
    const h = book.pages.flatMap((p) => p.elements).find((e) => e.type === 'text' && e.role === 'day-heading')
    expect(h && h.type === 'text' && h.text).toBe('Day 1')
    expect(h && h.type === 'text' && h.font).toBe('caveat')
  })
  test('every picked photo appears exactly once; unpicked ones never', () => {
    const b = bookWith(17); b.picks = b.picks.filter((id) => id !== 'p3')
    const out = autoLayout(b, items(17))
    const ids = photos(out.pages).map((e) => e.photoId)
    expect(ids.slice().sort()).toEqual(b.picks.slice().sort())
    // The back cover repeats a few of them.
    const back = out.pages.at(-1)!.elements.filter((e): e is Extract<Element, { type: 'photo' }> => e.type === 'photo' && e.role === 'back-photo')
    expect(back).toHaveLength(3)
    for (const e of back) expect(b.picks).toContain(e.photoId)
  })
  test('1-3 polaroids per page, each with tape, captioned with its day', () => {
    const book = autoLayout(bookWith(23), items(23))
    for (const p of book.pages.filter((p) => p.kind === 'content')) {
      const n = photos([p]).length
      expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(3)
      expect(p.elements.filter((e) => e.type === 'tape').length).toBe(n)
      for (const ph of photos([p])) { expect(ph.frame).toBe('polaroid'); expect(ph.caption).toMatch(new RegExp(`^Day ${p.day} · \\d+ Nov$`)) }
    }
  })
  test('rotation deterministic, 2-6 degrees', () => {
    const a = photos(autoLayout(bookWith(12), items(12)).pages), b = photos(autoLayout(bookWith(12), items(12)).pages)
    expect(a.map((e) => e.rotation)).toEqual(b.map((e) => e.rotation))
    for (const e of a) { expect(Math.abs(e.rotation)).toBeGreaterThanOrEqual(2); expect(Math.abs(e.rotation)).toBeLessThanOrEqual(6) }
  })
  test('does not mutate input; keeps crew, picks; sets dateRange', () => {
    const b = { ...bookWith(10), crew: [member(1)] }
    const before = JSON.stringify(b)
    const out = autoLayout(b, items(10))
    expect(JSON.stringify(b)).toBe(before)
    expect(out.crew).toEqual(b.crew); expect(out.picks).toEqual(b.picks)
    expect(out.dateRange).toEqual(['2024-11-05', '2024-11-07'])
  })
  test('cover has kraft background, title, dates, hero', () => {
    const c = autoLayout(bookWith(10), items(10)).pages[0]
    expect(c.background).toBe('kraft')
    const t = (r: string) => c.elements.find((e) => e.type === 'text' && e.role === r)
    expect((t('title') as { text: string }).text).toBe('Goa 2024')
    expect((t('dates') as { text: string }).text).toBe('5 – 7 November 2024')
    expect(c.elements.some((e) => e.type === 'photo' && e.role === 'cover-hero')).toBe(true)
  })
  test('cover has a couple of stickers inside the safe box', () => {
    const b = bookWith(10)
    const c = autoLayout(b, items(10)).pages[0]
    const stickers = c.elements.filter((e) => e.type === 'sticker')
    expect(stickers.length).toBe(2)
    for (const st of stickers) {
      expect((st as { stickerId: string }).stickerId).toMatch(/^tw:/)
      expect(inside(rotatedBounds(st.box, st.rotation), safeBox(b, 'right'))).toBe(true)
    }
  })
  test('draft captions default to the day and date', () => {
    const out = autoLayout(bookWith(8), items(8))
    const content = out.pages.filter((p) => p.kind === 'content')
    const caps = photos(content).map((e) => e.caption)
    expect(caps[0]).toBe('Day 1 · 5 Nov')
    expect(caps.at(-1)).toBe('Day 2 · 6 Nov')
  })
  test('cover date formats', () => {
    const mk = (a: string, z: string) => {
      const its = [a, z].map((d, i) => ({ ...items(1)[0], id: `x${i}`, takenAt: `${d}T10:00:00` }))
      const b = { ...bookWith(0), picks: its.map((i) => i.id) }
      const t = autoLayout(b, its).pages[0].elements.find((e) => e.type === 'text' && e.role === 'dates')
      return t && t.type === 'text' ? t.text : undefined
    }
    expect(mk('2024-10-28', '2024-11-02')).toBe('28 Oct – 2 Nov 2024')
    expect(mk('2024-12-28', '2025-01-02')).toBe('28 Dec 2024 – 2 Jan 2025')
  })
  test('no dated items: no dates text, dateRange null', () => {
    const b = bookWith(0)
    const out = autoLayout(b, [])
    expect(out.dateRange).toBeNull()
    expect(out.pages[0].elements.some((e) => e.type === 'text' && e.role === 'dates')).toBe(false)
  })
})

describe('layoutCrewPage', () => {
  test('heading, face + name + nickname per member, stamp with year', () => {
    const page = layoutCrewPage({ ...bookWith(3), dateRange: ['2024-11-05', '2024-11-07'], crew: [member(1), member(2, { nickname: undefined, facePhotoId: undefined })] })
    expect(page.kind).toBe('crew')
    const txt = (r: string) => page.elements.filter((e) => e.type === 'text' && e.role === r)
    expect(txt('title').map((e) => (e as { text: string }).text)).toEqual(['Who was on this trip'])
    expect(txt('crew-name').length).toBe(2); expect(txt('crew-nickname').length).toBe(1)
    expect(page.elements.filter((e) => e.type === 'photo' && e.role === 'crew-face').length).toBe(1)
    const st = page.elements.find((e) => e.type === 'stamp')
    expect(st && st.type === 'stamp' && st.lines).toEqual(['CREW', '2024'])
  })
  test('16 members fit inside the left safe box; more than 16 lays out first 16', () => {
    const book = bookWith(3)
    for (const n of [16, 20]) {
      const page = layoutCrewPage({ ...book, crew: Array.from({ length: n }, (_, i) => member(i)) })
      expect(page.elements.filter((e) => e.type === 'text' && e.role === 'crew-name').length).toBe(16)
      const s = safeBox(book, 'left')
      for (const e of page.elements) expect(inside(rotatedBounds(e.box, e.rotation), s), `${n} ${e.type}`).toBe(true)
    }
  })
  test('stamp omits year when dateRange null', () => {
    const st = layoutCrewPage(bookWith(0)).elements.find((e) => e.type === 'stamp')
    expect(st && st.type === 'stamp' && st.lines).toEqual(['CREW'])
  })
})

describe('layoutDedicationPage', () => {
  const texts = (p: Page) => p.elements.filter((e) => e.type === 'text').map((e) => e as Extract<Element, { type: 'text' }>)
  test('member with note', () => {
    const p = layoutDedicationPage(bookWith(1), member(1, { note: 'Thanks!' }))
    const t = texts(p)
    expect(t.find((e) => !e.role)?.text).toBe('This copy belongs to')
    expect(t.find((e) => e.role === 'dedication-name')?.text).toBe('Person 1')
    expect(t.find((e) => e.role === 'dedication-note')?.text).toBe('Thanks!')
    expect(t.find((e) => e.role === 'dedication-signature')?.text).toBe('— Atish')
  })
  test('empty note omitted; null member', () => {
    expect(texts(layoutDedicationPage(bookWith(1), member(1))).some((e) => e.role === 'dedication-note')).toBe(false)
    const t = texts(layoutDedicationPage(bookWith(1), null))
    expect(t.find((e) => e.role === 'dedication-name')?.text).toBe('This book belongs to the crew')
    expect(t.some((e) => e.role === 'dedication-signature')).toBe(true)
  })
  test('empty author omits the signature rather than rendering a bare dash', () => {
    for (const author of ['', '   ']) {
      const book = { ...bookWith(1), author }
      for (const m of [null, member(1, { note: 'Thanks!' })]) {
        const els = layoutDedicationPage(book, m).elements
        expect(texts({ elements: els } as Page).some((e) => e.role === 'dedication-signature' || e.text.startsWith('—'))).toBe(false)
        const s = safeBox(book, 'right')
        const top = Math.min(...els.map((e) => e.box.y)), bottom = Math.max(...els.map((e) => e.box.y + e.box.h))
        expect(Math.abs((top + bottom) / 2 - (s.y + s.h / 2))).toBeLessThanOrEqual(1)
      }
    }
  })
  test('block is vertically centred within 1 mm', () => {
    const book = bookWith(1), s = safeBox(book, 'right')
    for (const m of [null, member(1), member(1, { note: 'Thanks for everything!' })]) {
      const els = layoutDedicationPage(book, m).elements
      const top = Math.min(...els.map((e) => e.box.y)), bottom = Math.max(...els.map((e) => e.box.y + e.box.h))
      expect(Math.abs((top + bottom) / 2 - (s.y + s.h / 2))).toBeLessThanOrEqual(1)
    }
  })
  test('estimateTextHeightMm: one word is one line, a forced wrap is two', () => {
    const em = 12 * 0.3528, lh = em * 1.3
    expect(estimateTextHeightMm('Hello', 12, 100)).toBeCloseTo(lh)
    const cpl = Math.floor(30 / (em * 0.5))
    expect(estimateTextHeightMm('a'.repeat(cpl), 12, 30)).toBeCloseTo(lh)
    expect(estimateTextHeightMm('a'.repeat(cpl - 2) + ' bbb', 12, 30)).toBeCloseTo(2 * lh)
    expect(estimateTextHeightMm('a'.repeat(cpl + 1), 12, 30)).toBeCloseTo(2 * lh)
  })
  test('DEDICATION_NOTE_MAX-char note shrinks (10-16pt) so its estimated height fits the box', () => {
    expect(DEDICATION_NOTE_MAX).toBe(400)
    const words = 'Lorem ipsum dolor sit amet consectetur. '.repeat(15).slice(0, DEDICATION_NOTE_MAX)
    for (const note of [words, 'x'.repeat(DEDICATION_NOTE_MAX)]) {
      for (const trim of [{ w: 203.2, h: 203.2, preset: '8in' }, { w: 148, h: 210, preset: 'A5' }, { w: 297, h: 210, preset: 'A4-landscape' }]) {
        const book = { ...bookWith(1), trim }
        const n = layoutDedicationPage(book, member(1, { note })).elements.find((e) => e.type === 'text' && e.role === 'dedication-note')
        if (!n || n.type !== 'text') throw new Error('no note')
        expect(n.sizePt).toBeGreaterThanOrEqual(10)
        expect(n.sizePt).toBeLessThanOrEqual(16)
        expect(estimateTextHeightMm(note, n.sizePt, n.box.w), trim.preset).toBeLessThanOrEqual(n.box.h)
        expect(inside(n.box, safeBox(book, 'right'))).toBe(true)
      }
    }
  })
  test('inside right safe box', () => {
    const book = bookWith(1)
    for (const e of layoutDedicationPage(book, member(1, { note: 'Thanks!' })).elements) expect(inside(rotatedBounds(e.box, e.rotation), safeBox(book, 'right'))).toBe(true)
  })
})

describe('layout', () => {
  // Snapshot taken before cover designs were added: a fresh diary/kraft book must lay out exactly as before.
  test('autoLayout of a fresh book is unchanged', () => {
    const r = (n: number) => Math.round(n * 1000) / 1000
    const out = autoLayout({ ...bookWith(14), crew: [member(1), member(2)] }, items(14))
    const summary = out.pages.map((p) => ({
      kind: p.kind, background: p.background, paperColor: p.paperColor, bgPhotoId: p.bgPhotoId, bgFade: p.bgFade, illustration: p.illustration,
      els: p.elements.map((e) => {
        const { id: _id, box, rotation, ...rest } = e
        void _id
        const extra = 'sizePt' in rest ? { ...rest, sizePt: r(rest.sizePt) } : rest
        const crop = 'crop' in rest ? { crop: { x: r(rest.crop.x), y: r(rest.crop.y), w: r(rest.crop.w), h: r(rest.crop.h) } } : {}
        return { ...extra, ...crop, box: [r(box.x), r(box.y), r(box.w), r(box.h)], rotation: r(rotation) }
      }),
    }))
    expect(summary).toMatchSnapshot()
  })
})

describe('layout in a style', () => {
  type TextEl = Extract<Element, { type: 'text' }>
  const texts = (p: Page) => p.elements.filter((e): e is TextEl => e.type === 'text')

  test('autoLayout in vintage gives map content pages and Special Elite headings', () => {
    const k = FONT_SCALE['special-elite'] / FONT_SCALE.caveat
    const diary = autoLayout({ ...bookWith(14), crew: [member(1)] }, items(14))
    const out = autoLayout({ ...bookWith(14), crew: [member(1)], theme: 'vintage' }, items(14))
    expect(out.pages.map((p) => p.kind)).toEqual(diary.pages.map((p) => p.kind))
    for (const p of out.pages) {
      const want = p.kind === 'content' || p.kind === 'notes' ? 'map' : p.kind === 'crew' || p.kind === 'dedication' ? 'lined' : 'kraft'
      expect([p.background, p.paperColor], p.kind).toEqual([want, undefined])
    }
    expect(out.pages.some((p) => p.kind === 'notes')).toBe(true)
    out.pages.forEach((p, i) => texts(p).forEach((t, j) => {
      const d = texts(diary.pages[i])[j]
      expect(t.font, `${p.kind} ${t.role}`).toBe('special-elite')
      expect(t.color).toBe(p.kind === 'cover' || p.kind === 'back' ? CREAM : '#5a3e2b')
      // The back blurb and day line are in the body font (Kalam in Diary), the rest in the heading font (Caveat).
      expect(t.sizePt).toBeCloseTo(d.sizePt * (t.role === 'back-blurb' || t.role === 'day-line' ? FONT_SCALE['special-elite'] / FONT_SCALE.kalam : k), 6)
    }))
    const heading = out.pages.flatMap(texts).find((t) => t.role === 'day-heading')!
    expect(heading).toMatchObject({ font: 'special-elite', color: '#5a3e2b' })
    for (const p of out.pages) for (const e of p.elements) {
      if (e.type === 'tape') expect(e.color).toBe('#c8a877')
      if (e.type === 'stamp') expect(e.color).toBe('#8b2e1f')
    }
  })

  test('autoLayout in scrapbook uses the illustrated cover, mixed tape and its papers', () => {
    const out = autoLayout({ ...bookWith(14), theme: 'scrapbook', cover: { design: 'illustrated', illustration: 'mountains' } }, items(14))
    const c = out.pages[0]
    expect(texts(c).find((t) => t.role === 'title')).toMatchObject({ font: 'amatic', color: INK_BLUE })
    for (const p of out.pages) {
      if (p.kind === 'content' || p.kind === 'notes') expect([p.background, p.paperColor]).toEqual(['dotted', undefined])
      if (p.kind === 'crew' || p.kind === 'dedication') expect([p.background, p.paperColor]).toEqual(['grid', undefined])
      for (const e of p.elements) if (e.type === 'tape') expect(e.color).toBe(pickTapeColor('scrapbook', e.id))
    }
  })

  test('per-person dedication pages use the book\'s style', () => {
    const book = { ...bookWith(1), theme: 'scrapbook' as const }
    const p = layoutDedicationPage(book, member(1, { note: 'Thanks!' }))
    expect([p.background, p.paperColor]).toEqual(['grid', undefined])
    const t = texts(p)
    const h = FONT_SCALE.amatic / FONT_SCALE.caveat
    const label = t.find((e) => !e.role)!
    expect(label).toMatchObject({ text: 'This copy belongs to', font: 'amatic', color: INK_BLUE })
    expect(label.sizePt).toBeCloseTo(22 * h, 6)
    expect(t.find((e) => e.role === 'dedication-name')).toMatchObject({ font: 'amatic', color: INK_BLUE, sizePt: 40 * h })
    expect(t.find((e) => e.role === 'dedication-signature')).toMatchObject({ font: 'amatic', color: INK_BLUE, sizePt: 22 * h })
    const note = t.find((e) => e.role === 'dedication-note')!
    expect(note).toMatchObject({ font: 'patrick-hand', color: INK_BLUE })
    expect(note.sizePt).toBeCloseTo(16 * FONT_SCALE['patrick-hand'] / FONT_SCALE.kalam, 6)

    const crew = layoutDedicationPage(book, null)
    expect(texts(crew).find((e) => e.role === 'dedication-name')).toMatchObject({ font: 'amatic', sizePt: 34 * h })
  })

  test('a long dedication note in a style still fits its box', () => {
    const note = 'Lorem ipsum dolor sit amet consectetur. '.repeat(15).slice(0, DEDICATION_NOTE_MAX)
    for (const theme of ['minimal', 'vintage', 'scrapbook'] as const) {
      for (const trim of [{ w: 148, h: 210, preset: 'A5' }, { w: 203.2, h: 203.2, preset: '8in' }]) {
        const book = { ...bookWith(1), theme, trim }
        const n = texts(layoutDedicationPage(book, member(1, { note }))).find((e) => e.role === 'dedication-note')!
        expect(n.sizePt).toBeGreaterThanOrEqual(10)
        expect(estimateTextHeightMm(note, n.sizePt, n.box.w), `${theme} ${trim.preset}`).toBeLessThanOrEqual(n.box.h)
      }
    }
  })
})
