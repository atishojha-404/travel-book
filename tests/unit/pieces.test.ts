import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { shortDate } from '../../src/core/dates'
import type { MediaItem } from '../../src/core/media'
import { newBook, PIECE_KINDS, type Book, type Element, type Page, type PieceEl, type PieceKind, type StyleId } from '../../src/core/model'
import { icon, MOOD, newPiece, PIECE_FIELDS, PIECE_LABEL, PIECE_SIZE, pieceParts, tint, WEATHER, type Part } from '../../src/core/pieces'
import { FONT_SCALE, STYLES } from '../../src/core/styles'

const book = (over: Partial<Book> = {}): Book => ({ ...newBook('Goa 2024', 'Atish'), dateRange: ['2024-11-02', '2024-11-04'], ...over })
const page = (over: Partial<Page> = {}): Page => ({ id: 'p', kind: 'content', background: 'plain', elements: [], ...over })
const centre = { x: 50, y: 60 }

describe('newPiece', () => {
  it('boarding pass on day 2 uses that day\'s date and the author', () => {
    const el = newPiece('boarding', book(), page({ day: 2 }), centre)
    expect(el.fields.date).toBe(shortDate('2024-11-03'))
    expect(el.fields.name).toBe('Atish')
    expect(el.fields).toMatchObject({ from: 'KTM', to: 'PKR', flight: 'YT 671', seat: '12A' })
  })
  it('day arithmetic rolls over month ends', () => {
    expect(newPiece('ticket', book({ dateRange: ['2024-11-29', '2024-12-03'] }), page({ day: 4 }), centre).fields.date).toBe(shortDate('2024-12-02'))
  })
  describe('a trip with a gap (photos on 3 Nov and 6 Nov only)', () => {
    const item = (id: string, takenAt: string, camera: string | null = null): MediaItem => ({
      id, relPath: `${id}.jpg`, size: 1, kind: 'jpg', takenAt, camera, orientation: 1, width: 400, height: 300,
    })
    const photoEl = (photoId: string): Element =>
      ({ id: `e-${photoId}`, type: 'photo', photoId, box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' }) as Element
    const items = [item('a', '2024-11-03T10:00:00'), item('b', '2024-11-06T09:00:00', 'cam')]
    // The date range starts on an unpicked earlier photo (1 Nov), and day 2 is the second date with picks.
    const gap = (over: Partial<Book> = {}) => book({
      dateRange: ['2024-11-01', '2024-11-06'], picks: ['a', 'b'],
      photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })),
      pages: [page({ id: 'd1', day: 1, elements: [photoEl('a')] }), page({ id: 'd2', day: 2, elements: [photoEl('b')] })],
      ...over,
    })
    it('a ticket on day 2 reads 6 Nov, with or without the media items', () => {
      const b = gap()
      expect(newPiece('ticket', b, b.pages[1], centre, items).fields.date).toBe(shortDate('2024-11-06'))
      expect(newPiece('ticket', b, b.pages[1], centre).fields.date).toBe(shortDate('2024-11-06'))
      expect(newPiece('boarding', b, b.pages[0], centre, items).fields.date).toBe(shortDate('2024-11-03'))
    })
    it('a day page with no photos of its own takes the date of that book day among the picks', () => {
      const b = gap()
      expect(newPiece('ticket', b, page({ day: 2 }), centre, items).fields.date).toBe(shortDate('2024-11-06'))
    })
    it('the camera offset moves a photo to its corrected date', () => {
      const b = gap({ cameraOffsetsMin: { cam: 24 * 60 } })
      expect(newPiece('ticket', b, b.pages[1], centre, items).fields.date).toBe(shortDate('2024-11-07'))
    })
  })
  it('a page that is not a day page uses the first date; no trip dates leave it empty (absent)', () => {
    expect(newPiece('ticket', book(), page(), centre).fields.date).toBe(shortDate('2024-11-02'))
    expect('date' in newPiece('ticket', book({ dateRange: null }), page({ day: 2 }), centre).fields).toBe(false)
  })
  it('a day piece starts with the day\'s distance when the route has one', () => {
    const items = Array.from({ length: 13 }, (_, i): MediaItem => ({
      id: `r${i}`, relPath: `r${i}.jpg`, size: 1, kind: 'jpg', takenAt: `2024-11-02T${String(8 + i).padStart(2, '0')}:00:00`,
      camera: null, orientation: 1, width: 400, height: 300, gps: [27.7 + i / 111.195, 85.3],
    }))
    const b = book({ picks: items.map((i) => i.id) })
    expect(newPiece('day', b, page({ day: 1 }), centre, items).fields.distance).toBe('12 km')
    expect('distance' in newPiece('day', b, page({ day: 1 }), centre).fields).toBe(false)
    expect('distance' in newPiece('day', b, page(), centre, items).fields).toBe(false)
    expect('distance' in newPiece('day', b, page({ day: 5 }), centre, items).fields).toBe(false)
    expect('distance' in newPiece('ticket', b, page({ day: 1 }), centre, items).fields).toBe(false)
  })
  it('is centred, at the default size, unrotated, with the accent', () => {
    for (const kind of PIECE_KINDS) {
      const el = newPiece(kind, book({ theme: 'vintage' }), page(), centre)
      const { w, h } = PIECE_SIZE[kind]
      expect(el.box).toEqual({ x: centre.x - w / 2, y: centre.y - h / 2, w, h })
      expect(el.rotation).toBe(0)
      expect(el.color).toBe(STYLES.vintage.stamp[0])
      expect(el.type).toBe('piece')
    }
  })
  it('fields only hold keys of the kind, and no empty values', () => {
    for (const kind of PIECE_KINDS) {
      const el = newPiece(kind, book({ title: '', author: '', dateRange: null }), page(), centre)
      const keys = PIECE_FIELDS[kind].map((f) => f.key)
      for (const [k, v] of Object.entries(el.fields)) { expect(keys).toContain(k); expect(v).not.toBe('') }
    }
  })
  it('postcard and tag use the title; day card has weather and mood only', () => {
    expect(newPiece('postcard', book(), page(), centre).fields).toEqual({ place: 'Goa 2024', message: 'Wish you were here!', to: 'Everyone at home' })
    expect(newPiece('tag', book(), page(), centre).fields).toEqual({ name: 'Atish', from: 'Home', to: 'Goa 2024' })
    const day = newPiece('day', book(), page(), centre)
    expect(day.fields).toEqual({ weather: 'sunny', mood: 'happy' })
    expect('place' in day.fields).toBe(false)
  })
  it('gives unique ids', () => {
    expect(newPiece('day', book(), page(), centre).id).not.toBe(newPiece('day', book(), page(), centre).id)
  })
})

describe('piece constants', () => {
  it('labels, weather and mood', () => {
    expect(PIECE_KINDS.map((k) => PIECE_LABEL[k])).toEqual(['Ticket', 'Boarding pass', 'Postcard', 'Luggage tag', 'Day details'])
    expect(WEATHER.map((w) => w.twemoji)).toEqual(['2600', '26c5', '2601', '1f327', '2744', '1f32c'])
    expect(MOOD.map((m) => m.id)).toEqual(['happy', 'loved', 'tired', 'party', 'exhausted', 'thoughtful'])
  })
})

describe('pieceParts (the one description both renderers draw)', () => {
  const full: Record<PieceKind, Record<string, string>> = {
    ticket: { title: 'Train', place: 'Kathmandu', date: '2 Nov', number: '042' },
    boarding: { from: 'KTM', to: 'PKR', flight: 'YT 671', seat: '12A', date: '3 Nov', name: 'Atish' },
    postcard: { place: 'Goa 2024', message: 'Wish you were here!', to: 'Everyone at home' },
    tag: { name: 'Atish', from: 'Home', to: 'Goa' },
    day: { place: 'Pokhara', weather: 'rain', mood: 'thoughtful', distance: '12 km' },
  }
  const piece = (kind: PieceKind, scale = 1, fields = full[kind], color = '#2a8c82'): PieceEl => ({
    id: 'x', type: 'piece', kind, rotation: 0, color, fields,
    box: { x: 7, y: 9, w: PIECE_SIZE[kind].w * scale, h: PIECE_SIZE[kind].h * scale },
  })
  const slots = (parts: Part[]) => parts.filter((p): p is Extract<Part, { shape: 'slot' }> => p.shape === 'slot')
  const slot = (parts: Part[], text: string) => {
    const s = slots(parts).find((p) => p.text === text)
    if (!s) throw new Error(`no slot "${text}"`)
    return s
  }
  const icons = (parts: Part[]) => parts.filter((p): p is Extract<Part, { shape: 'icon' }> => p.shape === 'icon')
  const pathNums = (d: string) => (d.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number)
  /** Every length in a part, in a fixed order (maxLines is a count, not a length). */
  const lengths = (p: Part): number[] => {
    const box = (b: { x: number; y: number; w: number; h: number }) => [b.x, b.y, b.w, b.h]
    const stroke = 'strokeW' in p && p.strokeW !== undefined ? [p.strokeW] : []
    const dash = 'dash' in p && p.dash ? p.dash : []
    switch (p.shape) {
      case 'rect': return [...box(p.box), p.radius, ...stroke, ...dash]
      case 'path': return [...pathNums(p.d), ...stroke, ...dash]
      case 'line': return [p.from.x, p.from.y, p.to.x, p.to.y, ...stroke, ...dash]
      case 'circle': return [p.centre.x, p.centre.y, p.r, ...stroke]
      case 'icon': return box(p.box)
      case 'slot': return [...box(p.box), p.sizeMm]
    }
  }
  /** The extent a part covers, strokes included. */
  const extent = (p: Part): { x0: number; y0: number; x1: number; y1: number } => {
    const half = 'strokeW' in p && p.strokeW !== undefined && ('stroke' in p && p.stroke) ? p.strokeW / 2 : 0
    const of = (xs: number[], ys: number[]) => ({ x0: Math.min(...xs) - half, y0: Math.min(...ys) - half, x1: Math.max(...xs) + half, y1: Math.max(...ys) + half })
    switch (p.shape) {
      case 'rect': case 'icon': case 'slot': return of([p.box.x, p.box.x + p.box.w], [p.box.y, p.box.y + p.box.h])
      case 'path': { const n = pathNums(p.d); return of(n.filter((_, i) => i % 2 === 0), n.filter((_, i) => i % 2 === 1)) }
      case 'line': return of([p.from.x, p.to.x], [p.from.y, p.to.y])
      case 'circle': return of([p.centre.x - p.r, p.centre.x + p.r], [p.centre.y - p.r, p.centre.y + p.r])
    }
  }

  it('every part of every kind lies inside the piece, at default, half and double size', () => {
    for (const kind of PIECE_KINDS) {
      for (const scale of [1, 0.5, 2]) {
        const el = piece(kind, scale)
        const parts = pieceParts(el, 'diary')
        expect(parts.length).toBeGreaterThan(3)
        for (const p of parts) {
          const e = extent(p)
          const eps = 1e-6
          expect(e.x0, `${kind} ${scale} ${JSON.stringify(p)}`).toBeGreaterThanOrEqual(-eps)
          expect(e.y0, `${kind} ${scale} ${JSON.stringify(p)}`).toBeGreaterThanOrEqual(-eps)
          expect(e.x1, `${kind} ${scale} ${JSON.stringify(p)}`).toBeLessThanOrEqual(el.box.w + eps)
          expect(e.y1, `${kind} ${scale} ${JSON.stringify(p)}`).toBeLessThanOrEqual(el.box.h + eps)
        }
      }
    }
  })

  it('scales linearly: at double the box every length doubles, and nothing else changes', () => {
    for (const kind of PIECE_KINDS) {
      const one = pieceParts(piece(kind), 'minimal')
      const two = pieceParts(piece(kind, 2), 'minimal')
      expect(two.map((p) => p.shape)).toEqual(one.map((p) => p.shape))
      two.forEach((p, i) => {
        const a = lengths(one[i]), b = lengths(p)
        expect(b.length).toBe(a.length)
        b.forEach((v, j) => expect(v, `${kind} part ${i}`).toBeCloseTo(a[j] * 2, 2))
        if (p.shape === 'slot' && one[i].shape === 'slot') {
          const q = one[i] as Extract<Part, { shape: 'slot' }>
          expect([p.text, p.font, p.maxLines, p.align, p.color]).toEqual([q.text, q.font, q.maxLines, q.align, q.color])
        }
      })
    }
  })

  it('boarding pass: accent band with white "BOARDING PASS", a plane, and a slot per field', () => {
    const parts = pieceParts(piece('boarding'), 'minimal')
    const band = parts.find((p) => (p.shape === 'path' || p.shape === 'rect') && p.fill === '#2a8c82')
    expect(band).toBeDefined()
    expect(icons(parts).map((p) => p.twemoji)).toContain('2708')
    for (const v of Object.values(full.boarding)) expect(slot(parts, v).color).toBe(STYLES.minimal.ink)
    expect(slot(parts, 'BOARDING PASS').color).toBe('#ffffff')
    for (const label of ['FLIGHT', 'SEAT', 'DATE', 'NAME']) slot(parts, label)
  })

  it('field slots carry their field key; fixed labels have none', () => {
    for (const kind of PIECE_KINDS) {
      const ss = slots(pieceParts(piece(kind), 'diary'))
      const keyed = ss.filter((s) => s.key !== undefined).map((s) => s.key)
      expect(keyed, kind).toEqual(PIECE_FIELDS[kind].map((f) => f.key))
    }
    const b = pieceParts(piece('boarding'), 'diary')
    expect(slot(b, 'KTM').key).toBe('from')
    expect(slot(b, 'BOARDING PASS').key).toBeUndefined()
    expect(slot(pieceParts(piece('day'), 'diary'), 'Rain').key).toBe('weather')
  })

  it('empty fields leave their slot out but keep the rest in place', () => {
    const all = pieceParts(piece('boarding'), 'minimal')
    const noSeat = pieceParts(piece('boarding', 1, { ...full.boarding, seat: '' }), 'minimal')
    expect(slots(noSeat).map((s) => s.text)).not.toContain('')
    expect(slots(noSeat).length).toBe(slots(all).length - 1)
    expect(slot(noSeat, 'KTM').box).toEqual(slot(all, 'KTM').box)
    expect(slot(noSeat, 'SEAT')).toBeDefined()
  })

  it('day details with only weather shows one icon row, with its label, at the top row', () => {
    // The place row is taller than the others, so compare where the rows start, not the icons.
    const top = slots(pieceParts(piece('day'), 'diary'))[0]
    const parts = pieceParts(piece('day', 1, { weather: 'partly' }), 'diary')
    expect(icons(parts).map((p) => p.twemoji)).toEqual(['26c5'])
    expect(slots(parts).map((s) => s.text)).toEqual(['Partly cloudy'])
    expect(slots(parts)[0].box.y).toBe(top.box.y)
    expect(icons(parts)[0].box.x).toBe(icons(pieceParts(piece('day'), 'diary'))[0].box.x)
  })

  it('day details: full card has the four rows in order; bad choices hide their row; empty card is just a card', () => {
    const parts = pieceParts(piece('day'), 'diary')
    expect(icons(parts).map((p) => p.twemoji)).toEqual(['1f4cd', '1f327', '1f914', '1f97e'])
    expect(slots(parts).map((s) => s.text)).toEqual(['Pokhara', 'Rain', 'Thoughtful', '12 km'])
    const ys = icons(parts).map((p) => p.box.y)
    expect([...ys].sort((a, b) => a - b)).toEqual(ys)
    const bad = pieceParts(piece('day', 1, { weather: 'hail', mood: 'happy' }), 'diary')
    expect(slots(bad).map((s) => s.text)).toEqual(['Happy'])
    const empty = pieceParts(piece('day', 1, {}), 'diary')
    expect(icons(empty)).toEqual([])
    expect(slots(empty)).toEqual([])
    expect(empty.length).toBeGreaterThan(0)
  })

  it('big text uses the heading font, the rest the body font, sized by FONT_SCALE', () => {
    const check = (theme: StyleId, heading: string, body: string) => {
      const t = pieceParts(piece('ticket'), theme)
      expect(slot(t, 'Train').font).toBe(heading)
      expect(slot(t, '2 Nov').font).toBe(body)
      expect(slot(t, '042').font).toBe(body)
      const b = pieceParts(piece('boarding'), theme)
      for (const v of ['KTM', 'PKR', 'BOARDING PASS']) expect(slot(b, v).font).toBe(heading)
      for (const v of ['YT 671', 'Atish', 'FLIGHT']) expect(slot(b, v).font).toBe(body)
      const p = pieceParts(piece('postcard'), theme)
      expect(slot(p, 'Goa 2024').font).toBe(heading)
      expect(slot(p, 'Wish you were here!').font).toBe(body)
      expect(slot(p, 'Greetings from').font).toBe(body)
    }
    check('minimal', 'playfair', 'nunito')
    check('diary', 'caveat', 'kalam')
    // the same slot in two fonts differs exactly by the fonts' scale
    const a = slot(pieceParts(piece('ticket'), 'diary'), 'Train').sizeMm
    const b = slot(pieceParts(piece('ticket'), 'minimal'), 'Train').sizeMm
    expect(b / a).toBeCloseTo(FONT_SCALE.playfair / FONT_SCALE.caveat, 6)
  })

  it('line limits: ticket title 2, places 2, postcard message 4, others 1', () => {
    const t = pieceParts(piece('ticket'), 'diary')
    expect(slot(t, 'Train').maxLines).toBe(2)
    expect(slot(t, 'Kathmandu').maxLines).toBe(2)
    expect(slot(t, '042').maxLines).toBe(1)
    const p = pieceParts(piece('postcard'), 'diary')
    expect(slot(p, 'Wish you were here!').maxLines).toBe(4)
    expect(slot(p, 'Goa 2024').maxLines).toBe(2)
    expect(slot(p, 'Everyone at home').maxLines).toBe(1)
    expect(slot(pieceParts(piece('day'), 'diary'), 'Pokhara').maxLines).toBe(2)
  })

  it('tints come from the accent', () => {
    expect(tint('#2a8c82', 0)).toBe('#2a8c82')
    expect(tint('#2a8c82', 1)).toBe('#ffffff')
    expect(tint('#000000', 0.5)).toBe('#808080')
    const fills = pieceParts(piece('ticket', 1, full.ticket, '#000000'), 'diary').map((p) => ('fill' in p ? p.fill : undefined))
    expect(fills.some((f) => f && f !== '#000000' && f !== '#ffffff' && /^#(\w\w)\1\1$/.test(f))).toBe(true)
  })

  it('every icon a piece can show is a bundled Twemoji file', () => {
    expect(icon('2708')).toBe('tw:2708')
    const ids = new Set(['2708', '1f4cd', '1f97e', ...WEATHER.map((w) => w.twemoji), ...MOOD.map((m) => m.twemoji)])
    for (const kind of PIECE_KINDS) for (const p of icons(pieceParts(piece(kind), 'diary'))) expect(ids).toContain(p.twemoji)
    for (const id of ids) expect(existsSync(`public/stickers/${icon(id).slice(3)}.svg`), id).toBe(true)
  })
})
