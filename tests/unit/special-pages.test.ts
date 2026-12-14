import { describe, expect, it } from 'vitest'
import { crewCell, rotatedBounds } from '../../src/core/layout/diary'
import { pageSide } from '../../src/core/layout/spreads'
import {
  SPECIAL_LABEL, buildSpecial, insertSpecial, specialDisabled, specialHint, tripStats, type SpecialKind,
} from '../../src/core/layout/specialPages'
import { applyStyle } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type CrewMember, type Element, type Page, type PieceEl } from '../../src/core/model'
import { History, insertPageAfter } from '../../src/core/ops'
import { STYLES } from '../../src/core/styles'
import { safeBox } from '../../src/core/units'

type TextEl = Extract<Element, { type: 'text' }>
type PhotoEl = Extract<Element, { type: 'photo' }>

const item = (id: string, takenAt: string | null): MediaItem =>
  ({ id, relPath: `${id}.jpg`, size: 1, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 400, height: 300 })
const piece = (kind: PieceEl['kind'], fields: Record<string, string>): PieceEl =>
  ({ id: `pc-${Math.random()}`, type: 'piece', box: { x: 20, y: 20, w: 70, h: 32 }, rotation: 0, kind, fields, color: '#000000' })
const content = (id: string, elements: Element[] = []): Page => ({ id, kind: 'content', background: 'lined', elements })
const crew = (n: number): CrewMember[] =>
  Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `Member ${i + 1}`, ...(i % 2 ? { facePhotoId: `face${i}` } : {}) }))

function book(extra: Partial<Book> = {}): Book {
  return {
    ...newBook('Nepal 2024', 'Asha'), dateRange: ['2024-11-02', '2024-11-05'],
    pages: [
      { id: 'cover', kind: 'cover', background: 'kraft', elements: [] },
      { id: 'crew', kind: 'crew', background: 'lined', elements: [] },
      { id: 'ded', kind: 'dedication', background: 'lined', elements: [] },
      content('c1'),
      { id: 'n1', kind: 'notes', background: 'lined', elements: [] },
      { id: 'n2', kind: 'notes', background: 'lined', elements: [] },
      { id: 'n3', kind: 'notes', background: 'lined', elements: [] },
      { id: 'back', kind: 'back', background: 'kraft', elements: [] },
    ],
    ...extra,
  }
}

const texts = (p: Page) => p.elements.filter((e): e is TextEl => e.type === 'text')
const photos = (p: Page) => p.elements.filter((e): e is PhotoEl => e.type === 'photo')
const card = (b: Book, label: string) => tripStats(b).find(c => c.label === label)

describe('tripStats', () => {
  it('counts the calendar days in the date range', () => {
    expect(card(book(), 'Days')?.value).toBe('4')
  })

  it('counts distinct places, ignoring example values', () => {
    const b = book()
    const pieces = [
      piece('day', { place: 'Pokhara' }), piece('day', { place: 'pokhara ' }),
      piece('ticket', { place: 'Kathmandu' }), piece('postcard', { place: 'Nepal 2024' }),
      piece('ticket', { place: 'Bhaktapur' }), piece('boarding', { from: 'KTM' }), piece('day', { place: '  ' }),
    ]
    const withPieces = { ...b, pages: b.pages.map(p => (p.id === 'c1' ? content('c1', pieces) : p)) }
    expect(card(withPieces, 'Places')?.value).toBe('2')
  })

  it('sums kilometres in Day details distances, rounded', () => {
    const b = book()
    const pieces = [
      piece('day', { distance: '8.5 km' }), piece('day', { distance: '12km' }),
      piece('day', { distance: 'about 3 km' }), piece('day', { distance: 'far' }),
    ]
    const withPieces = { ...b, pages: b.pages.map(p => (p.id === 'c1' ? content('c1', pieces) : p)) }
    expect(card(withPieces, 'Kilometres')?.value).toBe('24')
  })

  it('reads a comma before three digits as a thousands separator, any other comma as a decimal point', () => {
    const km = (...distance: string[]) => {
      const b = book()
      const pieces = distance.map(d => piece('day', { distance: d }))
      return card({ ...b, pages: b.pages.map(p => (p.id === 'c1' ? content('c1', pieces) : p)) }, 'Kilometres')?.value
    }
    expect(km('1,200 km')).toBe('1200')
    expect(km('12,345,678 km')).toBe('12345678')
    expect(km('8,5 km', '1.5 km')).toBe('10')
    expect(km('1,25 km', '0,25km')).toBe('2')
  })

  it('keeps all six cards inside the safe box', () => {
    const b = book({ picks: ['a', 'b'], crew: crew(3) })
    const pieces = [piece('day', { place: 'Pokhara', distance: '1,200 km' })]
    const full = { ...b, pages: b.pages.map(p => (p.id === 'c1' ? content('c1', pieces) : p)) }
    expect(tripStats(full).map(c => c.label)).toEqual(['Days', 'Photos', 'Places', 'Kilometres', 'Crew', '2 – 5 November 2024'])
    for (const side of ['left', 'right'] as const) {
      const [p] = buildSpecial('stats', full, [], side)
      expect(texts(p).filter(t => t.role === 'body')).toHaveLength(6)
      const s = safeBox(full, side)
      for (const e of p.elements) {
        const r = rotatedBounds(e.box, e.rotation)
        expect(r.x, `${e.type} x`).toBeGreaterThanOrEqual(s.x - 1e-6)
        expect(r.y, `${e.type} y`).toBeGreaterThanOrEqual(s.y - 1e-6)
        expect(r.x + r.w, `${e.type} right`).toBeLessThanOrEqual(s.x + s.w + 1e-6)
        expect(r.y + r.h, `${e.type} bottom`).toBeLessThanOrEqual(s.y + s.h + 1e-6)
      }
    }
  })

  it('omits zero cards and gives the dates card the year range', () => {
    const b = book({ picks: ['a', 'b'], crew: crew(3) })
    expect(tripStats(b)).toEqual([
      { label: 'Days', value: '4' }, { label: 'Photos', value: '2' }, { label: 'Crew', value: '3' },
      { label: '2 – 5 November 2024', value: '2024' },
    ])
    expect(tripStats(book({ dateRange: null }))).toEqual([])
    expect(card(book({ dateRange: ['2024-12-30', '2025-01-02'] }), '30 Dec 2024 – 2 Jan 2025')?.value).toBe('2024–2025')
  })

  it('builds a title, a number and a label per card, and the stamp', () => {
    const b = book({ picks: ['a'], crew: crew(2) })
    const [p] = buildSpecial('stats', b, [], 'right')
    const ts = texts(p)
    expect(ts[0]).toMatchObject({ text: 'Our trip in numbers', role: 'title' })
    const n = tripStats(b).length
    expect(ts.filter(t => t.role === 'title')).toHaveLength(1 + n)
    expect(ts.filter(t => t.role === 'body').map(t => t.text)).toEqual(tripStats(b).map(c => c.label))
    const stamp = p.elements.find(e => e.type === 'stamp')
    expect(stamp).toMatchObject({ lines: ['THE END?'], color: STYLES.diary.stamp[0] })
  })
})

describe('packing list', () => {
  it('has the exact title, lines and backpack sticker', () => {
    const [p] = buildSpecial('packing', book(), [], 'left')
    const ts = texts(p)
    expect(ts[0]).toMatchObject({ text: 'What we packed', role: 'title' })
    expect(ts[1]).toMatchObject({
      role: 'body',
      text: [
        'Passport and tickets', 'Phone and charger', 'Camera', 'Comfortable shoes', 'Rain jacket', 'Sunscreen',
        'Snacks for the road', 'Something to read',
      ].map(l => `– ${l}`).join('\n'),
    })
    expect(p.elements.find(e => e.type === 'sticker')).toMatchObject({ stickerId: 'tw:1f392' })
  })
})

describe('best moments', () => {
  const days6 = Array.from({ length: 6 }, (_, d) => [
    item(`d${d + 1}a`, `2024-11-0${d + 1}T09:00:00`), item(`d${d + 1}b`, `2024-11-0${d + 1}T15:00:00`),
  ]).flat()

  it('picks the first photo of days 1, 3, 4 and 6 of six', () => {
    const b = book({ picks: days6.map(i => i.id) })
    const [p] = buildSpecial('moments', b, days6, 'right')
    expect(texts(p)[0]).toMatchObject({ text: 'Best moments', role: 'title' })
    const ph = photos(p)
    expect(ph.map(x => x.photoId)).toEqual(['d1a', 'd3a', 'd4a', 'd6a'])
    expect(ph.map(x => x.caption)).toEqual(['Day 1 · 1 Nov 2024', 'Day 3 · 3 Nov 2024', 'Day 4 · 4 Nov 2024', 'Day 6 · 6 Nov 2024'])
    expect(ph.every(x => x.frame === 'polaroid' && !x.role && x.rotation === 0)).toBe(true)
    expect(p.elements.filter(e => e.type === 'tape')).toHaveLength(4)
  })

  it('fills in with undated photos, uncaptioned, when fewer than four are dated', () => {
    const its = [item('a', '2024-11-02T10:00:00'), item('b', '2024-11-03T10:00:00'), item('u1', null), item('u2', null), item('u3', null)]
    const [p] = buildSpecial('moments', book({ picks: its.map(i => i.id) }), its, 'right')
    const ph = photos(p)
    expect(ph.map(x => x.photoId)).toEqual(['a', 'b', 'u1', 'u2'])
    expect(ph.map(x => x.caption)).toEqual(['Day 1 · 2 Nov 2024', 'Day 2 · 3 Nov 2024', '', ''])
  })

  it('spreads photos evenly when there are fewer than four days', () => {
    const its = Array.from({ length: 7 }, (_, i) => item(`p${i}`, `2024-11-0${i < 4 ? 2 : 3}T1${i}:00:00`))
    const [p] = buildSpecial('moments', book({ picks: its.map(i => i.id) }), its, 'right')
    expect(photos(p).map(x => x.photoId)).toEqual(['p0', 'p2', 'p4', 'p6'])
  })

  it('makes a sensible page from undated photos only, or from one photo', () => {
    const und = [item('u1', null), item('u2', null), item('u3', null)]
    const [p] = buildSpecial('moments', book({ picks: und.map(i => i.id) }), und, 'right')
    expect(photos(p).map(x => x.photoId)).toEqual(['u1', 'u2', 'u3'])
    expect(photos(p).every(x => x.caption === '')).toBe(true)
    const one = [item('only', '2024-11-02T10:00:00')]
    const [q] = buildSpecial('moments', book({ picks: ['only'] }), one, 'left')
    expect(photos(q).map(x => x.photoId)).toEqual(['only'])
    expect(photos(q)[0].box.w).toBeGreaterThan(80)
  })

  it('is disabled with no picks, or none of them among the loaded photos', () => {
    const a = [item('a', '2024-11-02T10:00:00')]
    expect(specialDisabled('moments', book(), a)).toBe('Pick some photos first')
    expect(specialDisabled('moments', book({ picks: ['a'] }), a)).toBeNull()
    expect(specialDisabled('moments', book({ picks: ['a'] }), [])).toBe('Pick some photos first')
    expect(specialDisabled('moments', book({ picks: ['gone'] }), a)).toBe('Pick some photos first')
    const b = book({ picks: ['gone'] })
    expect(insertSpecial('moments', 3, a)(b)).toBe(b)
  })
})

describe('crew awards', () => {
  it('pages at nine, awards in order and wrapping', () => {
    const b9 = book({ crew: crew(9) })
    expect(buildSpecial('awards', b9, [], 'right')).toHaveLength(1)
    const b = book({ crew: crew(11) })
    const pages = buildSpecial('awards', b, [], 'right')
    expect(pages).toHaveLength(2)
    for (const p of pages) expect(texts(p)[0]).toMatchObject({ text: 'Crew awards', role: 'title' })
    const awards = pages.flatMap(p => texts(p).filter(t => t.role === 'body').map(t => t.text))
    expect(awards[0]).toBe('Chief navigator')
    expect(awards[9]).toBe('Keeper of the plan')
    expect(awards[10]).toBe('Chief navigator')
    const names = pages.flatMap(p => texts(p).filter(t => t.role === 'crew-name').map(t => t.text))
    expect(names).toEqual(b.crew.map(m => m.name))
  })

  it('makes 2 pages for a crew of 10, the 10th member keeping the plan', () => {
    const pages = buildSpecial('awards', book({ crew: crew(10) }), [], 'right')
    expect(pages).toHaveLength(2)
    expect(texts(pages[1]).filter(t => t.role === 'body').map(t => t.text)).toEqual(['Keeper of the plan'])
  })

  it('gives faces the crew-face role', () => {
    const [p] = buildSpecial('awards', book({ crew: crew(4) }), [], 'right')
    const faces = photos(p)
    expect(faces.map(f => f.photoId)).toEqual(['face1', 'face3'])
    expect(faces.every(f => f.role === 'crew-face')).toBe(true)
  })

  it('caps the crew at MAX_CREW and is disabled with no crew', () => {
    const pages = buildSpecial('awards', book({ crew: crew(20) }), [], 'right')
    expect(pages.flatMap(p => texts(p).filter(t => t.role === 'crew-name'))).toHaveLength(16)
    expect(specialDisabled('awards', book(), [])).toBe('Add your crew first')
    expect(specialDisabled('awards', book({ crew: crew(1) }), [])).toBeNull()
    expect(specialDisabled('stats', book(), [])).toBeNull()
    expect(specialDisabled('packing', book(), [])).toBeNull()
  })

  // The grid sits between the title row and the foot of the safe box; rows are at most a face plus 22 mm tall
  // (name and award), and a short grid is centred in that space rather than hung from the top.
  for (const count of [1, 3, 5]) {
    it(`centres a grid of ${count} with rows no taller than they need`, () => {
      const b = book({ crew: crew(count) })
      const [p] = buildSpecial('awards', b, [], 'right')
      const s = safeBox(b, 'right')
      const full = { y: s.y + 12 + 3, h: s.h - 12 - 3 }
      const face = Math.min((s.w / 3) * 0.85, 40), ROW_MAX = face + 22
      const names = texts(p).filter(t => t.role === 'crew-name'), awards = texts(p).filter(t => t.role === 'body')
      // Cells start 1 mm above the face (the name's top less the face and its two 1 mm gaps).
      const cellTop = names[0].box.y - face - 2
      const rows = Math.ceil(count / 3)
      const pitch = rows > 1 ? names[3].box.y - names[0].box.y : ROW_MAX
      expect(pitch).toBeLessThanOrEqual(ROW_MAX + 1e-6)
      const gridBottom = cellTop + rows * pitch
      expect(Math.abs((cellTop - full.y) - (full.y + full.h - gridBottom))).toBeLessThan(0.5)
      for (const a of awards) expect(a.box.y + a.box.h).toBeLessThanOrEqual(gridBottom + 1e-6)
      for (const n of names) expect(n.box.y - face - 2).toBeGreaterThanOrEqual(cellTop - 1e-6)
    })
  }

  it('keeps the face size of a full nine-member page', () => {
    const b = book({ crew: crew(9) })
    const [p] = buildSpecial('awards', b, [], 'right')
    const s = safeBox(b, 'right')
    const area = { x: s.x, y: s.y + 15, w: s.w, h: s.h - 15 }
    const ref = crewCell(area, 9, 1, true)
    const f = photos(p)[0]
    expect(f.box).toEqual(ref.face)
  })
})

describe('every special page', () => {
  const its = Array.from({ length: 6 }, (_, d) => item(`d${d}`, `2024-11-0${d + 1}T09:00:00`))
  const full = book({ picks: its.map(i => i.id), crew: crew(10) })
  const KINDS: SpecialKind[] = ['stats', 'packing', 'moments', 'awards']

  it('has labels', () => {
    expect(SPECIAL_LABEL).toEqual({ stats: 'Trip stats', packing: 'Packing list', moments: 'Best moments', awards: 'Crew awards', map: 'Route map' })
  })

  for (const kind of KINDS) for (const side of ['left', 'right'] as const) {
    it(`${kind} (${side}) keeps every element inside the safe box`, () => {
      const pages = buildSpecial(kind, full, its, side)
      pages.forEach((p, k) => {
        expect(p).toMatchObject({ kind: 'content' })
        expect(p.day).toBeUndefined()
        const s = safeBox(full, k % 2 ? (side === 'left' ? 'right' : 'left') : side)
        for (const e of p.elements) {
          const r = rotatedBounds(e.box, e.rotation)
          expect(r.x, `${e.type} x`).toBeGreaterThanOrEqual(s.x - 1e-6)
          expect(r.y, `${e.type} y`).toBeGreaterThanOrEqual(s.y - 1e-6)
          expect(r.x + r.w, `${e.type} right`).toBeLessThanOrEqual(s.x + s.w + 1e-6)
          expect(r.y + r.h, `${e.type} bottom`).toBeLessThanOrEqual(s.y + s.h + 1e-6)
        }
      })
    })

    it(`${kind} (${side}) follows applyStyle`, () => {
      const b = { ...full, pages: [...full.pages.slice(0, 4), ...buildSpecial(kind, full, its, side), ...full.pages.slice(4)] }
      const after = applyStyle('vintage')(b)
      const built = after.pages.slice(4, 4 + after.pages.length - full.pages.length)
      const all = built.flatMap(texts)
      const title = all.find(t => t.role === 'title')!
      expect(title.font).toBe(STYLES.vintage.headingFont)
      expect(title.color).toBe(STYLES.vintage.ink)
      for (const t of all.filter(t => t.role === 'body')) expect(t.font).toBe(STYLES.vintage.bodyFont)
      if (kind !== 'moments') expect(all.some(t => t.role === 'body')).toBe(true)
    })
  }

  it('ids are unique', () => {
    const ids = KINDS.flatMap(k => buildSpecial(k, full, its, 'right')).flatMap(p => [p.id, ...p.elements.map(e => e.id)])
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('insertSpecial', () => {
  const its = [item('a', '2024-11-02T10:00:00')]

  it('adds the page where Add page would, with the same paper, as one op', () => {
    const b = book({ picks: ['a'] })
    const styled = { ...b, pages: b.pages.map(p => (p.id === 'c1' ? { ...p, background: 'grid' as const, paperColor: '#eeeeee' } : p)) }
    for (const after of [0, 3, 5, 7]) {
      const plain = insertPageAfter(after)(styled)
      const h = new History(styled)
      h.apply(insertSpecial('moments', after, its))
      const next = h.current
      const at = plain.pages.findIndex(p => !styled.pages.some(o => o.id === p.id))
      const sp = next.pages[at]
      expect(texts(sp)[0].text).toBe('Best moments')
      const { id: _a, elements: _b, ...addPaper } = plain.pages[at]
      const { id: _c, elements: _d, ...spPaper } = sp
      expect(spPaper).toEqual(addPaper)
      if (after >= 3) expect(sp).toMatchObject({ kind: 'content', background: 'grid', paperColor: '#eeeeee' })
      expect(next.pages.length % 4).toBe(0)
      expect(next.pages.map(p => p.kind)).toEqual(plain.pages.map(p => p.kind))
      // built for the side it lands on
      const s = safeBox(next, pageSide(at))
      for (const e of photos(sp)) expect(e.box.x).toBeGreaterThanOrEqual(s.x - 1e-6)
      expect(h.undo()).toBe(true)
      expect(h.current).toBe(styled)
      expect(h.canUndo).toBe(false)
    }
  })

  it('adds every awards page and re-pads to a multiple of 4', () => {
    const b = book({ crew: crew(12) })
    const next = insertSpecial('awards', 3, [])(b)
    expect(next.pages.length % 4).toBe(0)
    expect(next.pages.slice(4, 6).map(p => texts(p)[0].text)).toEqual(['Crew awards', 'Crew awards'])
    expect(next.pages.at(-1)!.kind).toBe('back')
  })

  it('does nothing when the kind is disabled', () => {
    const b = book()
    expect(insertSpecial('awards', 3, [])(b)).toBe(b)
    expect(insertSpecial('moments', 3, [])(b)).toBe(b)
  })
})

describe('route map', () => {
  const KM_LAT = 1 / 111.195
  const gpsItem = (id: string, takenAt: string, gps: [number, number]): MediaItem => ({ ...item(id, takenAt), gps })
  const route = [0, 1, 2].map(i => gpsItem(`g${i}`, `2024-11-0${i + 2}T09:00:00`, [27.7 + i * KM_LAT, 85.3]))
  const picked = (its: MediaItem[]) => book({ picks: its.map(i => i.id) })

  it('map is disabled with "Pick some photos first" without picks', () => {
    expect(specialDisabled('map', book(), route)).toBe('Pick some photos first')
  })

  it('map is disabled with "Not enough photo locations" when all photos are at one spot', () => {
    const spot = [0, 1, 2].map(i => gpsItem(`s${i}`, `2024-11-0${i + 2}T09:00:00`, [27.7 + i * 0.03 * KM_LAT, 85.3]))
    expect(specialDisabled('map', picked(spot), spot)).toBe('Not enough photo locations')
    const noGps = [item('n1', '2024-11-02T09:00:00'), item('n2', '2024-11-03T09:00:00')]
    expect(specialDisabled('map', picked(noGps), noGps)).toBe('Not enough photo locations')
    expect(specialDisabled('map', picked(route.slice(0, 1)), route)).toBe('Not enough photo locations')
    expect(specialDisabled('map', picked(route), route)).toBeNull()
  })

  it('has a hint only for the map', () => {
    expect(specialHint('map')).toBe("Drawn from your photos' locations — to leave a day out, delete its line, dot, number and any pin on it")
    for (const k of ['stats', 'packing', 'moments', 'awards'] as const) expect(specialHint(k)).toBeNull()
  })

  it("insertSpecial('map') adds one page in one op", () => {
    const b = picked(route)
    const h = new History(b)
    h.apply(insertSpecial('map', 3, route))
    const next = h.current
    const added = next.pages.filter(p => !b.pages.some(o => o.id === p.id) && p.elements.length)
    expect(added).toHaveLength(1)
    expect(texts(added[0])[0].text).toBe('Our route')
    expect(added[0]).toMatchObject({ kind: 'content' })
    expect(next.pages.length % 4).toBe(0)
    expect(h.undo()).toBe(true)
    expect(h.current).toBe(b)
    expect(h.canUndo).toBe(false)
    expect(insertSpecial('map', 3, route)(book())).toEqual(book())
    const nb = book()
    expect(insertSpecial('map', 3, route)(nb)).toBe(nb)
  })

  it('buildSpecial(map) is the route map page', () => {
    const pages = buildSpecial('map', picked(route), route, 'right')
    expect(pages).toHaveLength(1)
    expect(texts(pages[0])[0].text).toBe('Our route')
  })
})
