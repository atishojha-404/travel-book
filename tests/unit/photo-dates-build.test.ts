// Every use of a photo's time, with photos that have a day but no time: see src/core/photoDates.ts.
import { describe, expect, test } from 'vitest'
import { highestAlt } from '../../src/core/dayLine'
import { inTheAir } from '../../src/core/flight'
import { notesFileDays } from '../../src/core/friendNotes'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { homeTrimmed, routePoints } from '../../src/core/layout/routeMap'
import { bestMoments, insertSpecial, tripCounts } from '../../src/core/layout/specialPages'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { datedItems, setPhotoDays } from '../../src/core/photoDates'
import { newPiece, realDayDate } from '../../src/core/pieces'
import { dayPrompts } from '../../src/core/prompts'
import { pickPhotos, type Features } from '../../src/core/score'
import { bookKey, relink, withPhotos } from '../../src/core/serialize'

const item = (relPath: string, takenAt: string | null = null, extra: Partial<MediaItem> = {}): MediaItem => ({
  id: relPath, relPath, size: relPath.length * 100, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 1600, height: 1200, ...extra,
})
const hash = (i: number) => BigInt.asUintN(64, BigInt(i + 1) * 0x9e3779b97f4a7c15n).toString(16).padStart(16, '0')
const feat = (o: Partial<Features> = {}): Features => ({ sharpness: 2000, meanLuma: 128, clipped: 0, isScreenshot: false, dhash: hash(0), ...o })
const bookOf = (items: MediaItem[], picks: string[]): Book =>
  ({ ...newBook('T', 'A'), photos: items.map(({ id, relPath, size, takenAt }) => ({ id, relPath, size, takenAt })), picks })
const LAST = '2026-12-23'
const effective = (b: Book, items: MediaItem[]) => datedItems(items, b, LAST)
const texts = (b: Book, day: number) => b.pages.filter((p) => p.day === day).flatMap((p) => p.elements.flatMap((e) => (e.type === 'text' ? [e.text] : e.type === 'photo' ? [e.caption ?? ''] : [])))
const photosOn = (b: Book, day: number) => b.pages.filter((p) => p.day === day).flatMap((p) => p.elements.flatMap((e) => (e.type === 'photo' ? [e.photoId] : [])))

describe('pickPhotos', () => {
  const wa = (n: number, day = 5) => item(`IMG-2024110${day}-WA${String(n).padStart(4, '0')}.jpg`)
  const all = (items: MediaItem[]) => datedItems(items, { photos: [], picks: [], cameraOffsetsMin: {} }, LAST)
  test('photos sent the same day are not a burst; only a near-copy is dropped', () => {
    const items = all([wa(1), wa(2), wa(3)])
    // 1 and 2 differ by 6 bits: a burst if taken together, two photos if not. 3 is 2's near-copy.
    const feats = new Map([[items[0].id, feat({ dhash: '0000000000000000' })], [items[1].id, feat({ dhash: '000000000000003f' })], [items[2].id, feat({ dhash: '000000000000007f', sharpness: 100 })]])
    expect(pickPhotos(items, feats, {})).toEqual([items[0].id, items[1].id])
  })
  test('a copy a friend sent back gives way to the camera photo, also when it scores the same', () => {
    const items = all([wa(1), item('z.jpg', '2024-11-05T10:00:00'), item('y.jpg', '2024-11-05T18:00:00')])
    const feats = new Map([[items[0].id, feat()], [items[1].id, feat()], [items[2].id, feat({ dhash: hash(5) })]])
    expect(pickPhotos(items, feats, {})).toEqual(['z.jpg', 'y.jpg'])
  })
  test('both kinds get their share of the day, timed ones first', () => {
    const timed = Array.from({ length: 16 }, (_, i) => item(`c${i}.jpg`, `2024-11-05T${String(6 + i % 16).padStart(2, '0')}:00:00`))
    const sent = Array.from({ length: 16 }, (_, i) => wa(i))
    const items = all([...sent, ...timed])
    const feats = new Map(items.map((it, i) => [it.id, feat({ dhash: hash(i) })]))
    const picks = pickPhotos(items, feats, {}, 8)
    expect(picks).toHaveLength(8)
    expect(picks.map((id) => id.startsWith('IMG'))).toEqual([false, false, false, false, true, true, true, true])
  })
  test('a day of only sent photos is picked by quality, in name order', () => {
    const items = all([wa(3), wa(1), wa(2)])
    const feats = new Map(items.map((it, i) => [it.id, feat({ dhash: hash(i), sharpness: it.id.includes('0002') ? 200 : 2000 })]))
    expect(pickPhotos(items, feats, {})).toEqual([wa(1).id, wa(3).id])
  })
})

describe('photos taken for screenshots by their shape (features cached before say so too)', () => {
  const shot = feat({ isScreenshot: true })
  const one = (relPath: string, w: number, h: number, x: Partial<MediaItem> = {}) => {
    const i = item(relPath, '2024-11-05T10:00:00', { width: w, height: h, ...x })
    return pickPhotos([i], new Map([[i.id, shot]]), {}).length === 1
  }
  test.each<[string, number, number, boolean]>([
    ['IMG-20241105-WA0001.jpg', 1600, 900, true], ['IMG-20241105-WA0001.jpg', 900, 1600, true], ['viber_image_2024-11-05_10-23-45.jpg', 1600, 900, true],
    ['photo.jpg', 1600, 900, false], ['IMG-20241105-WA0001.jpg', 739, 1600, false], ['IMG-20241105-WA0001.jpg', 1600, 739, true], ['photo.jpg', 2532, 1170, false], ['photo.jpg', 1170, 2532, false],
    ['Screenshots/IMG-20241105-WA0001.jpg', 1600, 900, false], ['Screenshot_20241105.png', 2532, 1170, false],
  ])('%s at %i x %i is picked: %s', (name, w, h, picked) => { expect(one(name, w, h)).toBe(picked) })
  test('upright counts the turn the camera noted', () => {
    expect(one('IMG-20241105-WA0001.jpg', 1600, 739, { orientation: 6 })).toBe(false)
    expect(one('IMG-20241105-WA0001.jpg', 739, 1600, { orientation: 6 })).toBe(true)
  })
})

describe('building with photos without a time', () => {
  const camera = [
    item('a.jpg', '2024-11-05T09:00:00', { gps: [27.7, 85.3], alt: 1400 }), item('b.jpg', '2024-11-05T15:00:00', { gps: [27.75, 85.4], alt: 1500 }),
    item('c.jpg', '2024-11-07T09:00:00', { gps: [27.8, 85.5], alt: 1500 }),
  ]
  const sent = [item('IMG-20241105-WA0001.jpg'), item('IMG-20241106-WA0001.jpg', null, { gps: [28.5, 86], alt: 8000 }), item('IMG-20241225-WA0001.jpg'), item('IMG_7.jpg')]
  const items = [...camera, ...sent]
  const start = bookOf(items, items.map((i) => i.id).filter((id) => id !== 'IMG-20241225-WA0001.jpg')) // only offered its day
  start.photos[4].place = 'Namche'
  const now = effective(start, items)
  const built = autoLayout(start, now)

  test('days, captions, dates and place', () => {
    expect(built.dateRange).toEqual(['2024-11-05', '2024-11-07'])
    expect(photosOn(built, 1)).toEqual(['a.jpg', 'b.jpg', 'IMG-20241105-WA0001.jpg'])
    expect(photosOn(built, 2)).toEqual(['IMG-20241106-WA0001.jpg'])
    expect(photosOn(built, 3)).toEqual(['c.jpg'])
    expect(texts(built, 2)).toEqual(['Day 2 · Namche', 'Wed 6 Nov 2024', 'Day 2 · 6 Nov'])
    expect(built.pages.some((p) => p.elements.some((e) => e.type === 'photo' && ['IMG_7.jpg', 'IMG-20241225-WA0001.jpg'].includes(e.photoId)))).toBe(false)
  })
  test('the map takes the day numbers of the book and leaves out photos without a time', () => {
    const route = routePoints(built, now)
    expect(route.map((p) => p.day)).toEqual([1, 1, 3])
    expect(homeTrimmed(built, now)).toBeNull()
  })
  test('no height from a photo that may have been taken in the air, no sunrise and no flight', () => {
    expect(highestAlt([now[4]])).toBeNull()
    expect(highestAlt([now[0], now[4]])).toBe(1400)
    expect(inTheAir(now, {}).size).toBe(0)
    expect(dayPrompts(built, 2, now).all).not.toContain('The climb')
    expect(dayPrompts(built, 2, now).all).toContain('Arriving in Namche')
  })
  test('best moments and pieces know its day', () => {
    expect(bestMoments(built, now).map((m) => m.caption)).toContain('Day 3 · 7 Nov 2024')
    expect(realDayDate(built, 2, now)).toBe('2024-11-06')
    const page = built.pages.find((p) => p.day === 2)!
    expect(newPiece('ticket', built, page, { x: 50, y: 50 }, now).fields.date).toBe('6 Nov 2024')
    expect(notesFileDays(built, now).map((d) => d.date)).toEqual(['2024-11-05', '2024-11-06', '2024-11-07'])
  })
  test('a day set by hand outside the trip makes it longer; that is the owner\'s own choice', () => {
    const b = setPhotoDays(new Map([['IMG_7.jpg', '2024-11-09']]))(start)
    const out = autoLayout(b, effective(b, items))
    expect(out.dateRange).toEqual(['2024-11-05', '2024-11-09'])
    expect(photosOn(out, 4)).toEqual(['IMG_7.jpg'])
  })
  test('a trip of only sent photos builds a book with no map', () => {
    const only = [item('IMG-20241105-WA0001.jpg'), item('IMG-20241108-WA0001.jpg')]
    const b = bookOf(only, only.map((i) => i.id)), dated = effective(b, only)
    const out = autoLayout(b, dated)
    expect(out.dateRange).toEqual(['2024-11-05', '2024-11-08'])
    expect(routePoints(out, dated)).toEqual([])
    expect(bestMoments(out, dated).map((m) => m.caption)).toEqual(['Day 1 · 5 Nov 2024', 'Day 2 · 8 Nov 2024'])
  })
})

describe('what a name may do to the trip', () => {
  test('a photo dated by its name alone changes the dates of the book only when it is picked', () => {
    const items = [item('a.jpg', '2024-11-05T09:00:00'), item('b.jpg', '2024-11-07T09:00:00'), item('IMG_20241109_120000.jpg')]
    const start = bookOf(items, ['a.jpg', 'b.jpg'])
    expect(autoLayout(start, effective(start, items)).dateRange).toEqual(['2024-11-05', '2024-11-07'])
    const more = { ...start, picks: [...start.picks, 'IMG_20241109_120000.jpg'] }
    expect(autoLayout(more, effective(more, items)).dateRange).toEqual(['2024-11-05', '2024-11-09'])
  })
  test.each([['2024-11-07T10:00:00', ['2024-11-05', '2024-11-09']], ['2014-01-01T00:00:00', ['2014-01-01', '2024-11-09']]])('a book of chat photos keeps its days when a camera photo of %s comes', (at, range) => {
    const chat = [5, 6, 7, 8, 9].map((d) => item(`IMG-2024110${d}-WA0001.jpg`))
    const start = bookOf(chat, chat.map((i) => i.id))
    const built = autoLayout(start, effective(start, chat))
    const items = [...chat, item('DSC_1.JPG', at)]
    const again = withPhotos(built, items)
    const rebuilt = autoLayout(again, effective(again, items))
    expect(rebuilt.dateRange).toEqual(range)
    for (const d of [1, 2, 3, 4, 5]) expect(photosOn(rebuilt, d)).toEqual(photosOn(built, d))
  })
})

describe('a book from before photos were dated by name', () => {
  // Built when sent photos had no date; two of them were then put on day 2's page by hand, sent a day later.
  const camera = [item('a.jpg', '2024-11-05T09:00:00', { gps: [27.7, 85.3] }), item('b.jpg', '2024-11-06T09:00:00', { gps: [27.9, 85.6] }),
    item('c.jpg', '2024-11-07T09:00:00', { gps: [28.1, 85.9] }), item('d.jpg', '2024-11-07T10:00:00', { gps: [28.12, 85.9] })]
  const sent = [item('IMG-20241107-WA0001.jpg'), item('IMG-20241107-WA0002.jpg'), item('IMG-20241205-WA0002.jpg'), item('IMG_20241106_120000.jpg')]
  const raw = [...camera, ...sent]
  const built = autoLayout(bookOf(raw, camera.map((i) => i.id)), raw)
  const day2 = built.pages.findIndex((p) => p.day === 2)
  const old: Book = { ...built, pages: built.pages.map((p, i) => (i !== day2 ? p : { ...p, elements: [...p.elements, ...sent.slice(0, 2).map((s, k) =>
    ({ id: `hand${k}`, type: 'photo' as const, box: { x: 10, y: 10, w: 40, h: 30 }, rotation: 0, photoId: s.id, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' as const }))] })) }
  const now = effective(old, raw)

  test('opens as it was: the same book, nothing to save', () => {
    const linked = relink(old, now)
    expect(linked.book).toBe(old)
    expect(withPhotos(linked.book, now)).toBe(old)
    expect(now).not.toBe(raw) // the photos are there to pick, though
    expect(now.filter((i) => i.dated).map((i) => i.id)).toEqual([sent[0].id, sent[1].id, sent[3].id])
  })
  test('its days, stats, map, moments, prompts and pieces are what they were', () => {
    for (const day of [1, 2, 3]) {
      expect(realDayDate(old, day, now)).toBe(realDayDate(old, day, raw))
      expect(dayPrompts(old, day, now)).toEqual(dayPrompts(old, day, raw))
      const page = old.pages.find((p) => p.day === day)!
      expect(newPiece('ticket', old, page, { x: 9, y: 9 }, now).fields).toEqual(newPiece('ticket', old, page, { x: 9, y: 9 }, raw).fields)
    }
    expect(realDayDate(old, 2, now)).toBe('2024-11-06')
    expect(notesFileDays(old, now)).toEqual(notesFileDays(old, raw))
    expect(routePoints(old, now)).toEqual(routePoints(old, raw))
    expect(bestMoments(old, now).map((m) => m.item.id)).toEqual(bestMoments(old, raw).map((m) => m.item.id))
    expect(tripCounts(old)).toEqual(tripCounts(built))
    const strip = (b: Book) => JSON.parse(bookKey(b), (k, v) => (k === 'id' ? undefined : v))
    for (const kind of ['stats', 'moments', 'map'] as const) {
      expect(strip(insertSpecial(kind, 4, now)(old))).toEqual(strip(insertSpecial(kind, 4, raw)(old)))
    }
  })
  test('a rebuild with the same picks makes the same pages', () => {
    const strip = (b: Book) => JSON.parse(bookKey(b), (k, v) => (k === 'id' ? undefined : v))
    const a = strip(autoLayout(old, now)), b = strip(autoLayout(old, raw))
    // Tapes take their colour from the element's random id.
    const plain = (x: unknown) => JSON.stringify(x, (k, v) => (k === 'color' || k === 'rotation' ? undefined : v))
    expect(plain(a)).toBe(plain(b))
  })
})
