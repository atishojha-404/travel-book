// Editor-time and PDF-time words in the book's language: special pages, the route map, Day details distance,
// friends' notes, new pieces (and their weather and mood drawn in the language), the QR caption, and the friend-copy
// line, volume line and "Photo missing" in the PDF. Each value the app writes records what it said.
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { describe, expect, test, vi } from 'vitest'
import { addFriendNotes, type NotesFile } from '../../src/core/friendNotes'
import { LANGS, say, type LangId, type Said } from '../../src/core/lang'
import { buildSpecial } from '../../src/core/layout/specialPages'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type CrewMember, type Element, type FontId, type Page, type PieceEl } from '../../src/core/model'
import { buildPdf, type ExportDeps, type TraceEvent } from '../../src/core/pdf/export'
import { volumePages } from '../../src/core/pdf/volumes'
import { newPiece, pieceParts, type Part } from '../../src/core/pieces'
import { cleanQrCaption, newQrEl } from '../../src/core/qrCode'
import { fromJson, toJson } from '../../src/core/serialize'
import { safeBox } from '../../src/core/units'

type TextEl = Extract<Element, { type: 'text' }>
type StampEl = Extract<Element, { type: 'stamp' }>
type PhotoEl = Extract<Element, { type: 'photo' }>

const KM_LAT = 1 / 111.195 // degrees of latitude per km
const p2 = (n: number) => String(n).padStart(2, '0')
const item = (id: string, takenAt: string, gps?: [number, number]): MediaItem =>
  ({ id, relPath: `${id}.jpg`, size: 1, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 400, height: 300, ...(gps ? { gps } : {}) })
const pg = (id: string, kind: Page['kind'], day?: number, elements: Element[] = []): Page =>
  ({ id, kind, background: kind === 'notes' ? 'lined' : 'plain', elements, ...(day !== undefined ? { day } : {}) })
const crew = (n: number): CrewMember[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `Member ${i + 1}` }))

/** A 2–5 November 2024 book in `lang` with 4 picked photos, one a day, the first three 1.7 km apart going north. */
const its: MediaItem[] = [0, 1, 2, 3].map((i) => item(`p${i}`, `2024-11-${p2(2 + i)}T09:00:00`, i < 3 ? [27.7 + i * 1.7 * KM_LAT, 85.3] : undefined))
function bookIn(lang: LangId, extra: Partial<Book> = {}): Book {
  return {
    ...newBook('Nepal 2024', 'Asha'), ...(lang !== 'en' ? { lang: lang as Exclude<LangId, 'en'> } : {}),
    dateRange: ['2024-11-02', '2024-11-05'], crew: crew(3), picks: its.map((i) => i.id),
    pages: [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'), pg('d1', 'content', 1), pg('back', 'back')],
    ...extra,
  }
}

const texts = (p: Page) => p.elements.filter((e): e is TextEl => e.type === 'text')
const build = (kind: Parameters<typeof buildSpecial>[0], b: Book) => buildSpecial(kind, b, its, 'right')[0]

/** Every recorded value on the page reads exactly as its record in `lang`. */
function expectRecordsAgree(p: Page, lang: LangId) {
  for (const e of p.elements) {
    if (e.type === 'text' && e.said) expect(e.text, e.said.key).toBe(say(lang, e.said))
    if (e.type === 'stamp' && e.said) expect(e.lines.join('\n')).toBe(say(lang, e.said))
    if ((e.type === 'photo' || e.type === 'qr') && e.captionSaid) expect(e.caption).toBe(say(lang, e.captionSaid))
    if (e.type === 'piece' && e.fieldsSaid) for (const [k, s] of Object.entries(e.fieldsSaid)) expect(e.fields[k]).toBe(say(lang, s))
  }
}

describe('special pages in the book language', () => {
  test('German stats: title, labels, date card and stamp, recorded', () => {
    const p = build('stats', bookIn('de'))
    const ts = texts(p)
    expect(ts[0]).toMatchObject({ text: 'Unsere Reise in Zahlen', said: { key: 'specialTitle', args: ['stats'] } })
    const labels = ts.filter((t) => t.role === 'body')
    expect(labels.map((t) => t.text)).toEqual(['Tage', 'Fotos', 'Crew', '2.–5. November 2024'])
    expect(labels.map((t) => t.said)).toEqual([
      { key: 'statLabel', args: ['days'] }, { key: 'statLabel', args: ['photos'] }, { key: 'statLabel', args: ['crew'] },
      { key: 'range', args: ['2024-11-02', '2024-11-05'] },
    ])
    // The numbers are not words.
    expect(ts.filter((t) => t.role === 'title').slice(1).every((t) => t.said === undefined)).toBe(true)
    const stamp = p.elements.find((e): e is StampEl => e.type === 'stamp')!
    expect(stamp).toMatchObject({ lines: ['ENDE?'], said: { key: 'statsStamp' } })
    expectRecordsAgree(p, 'de')
  })

  test('Nepali stats', () => {
    const p = build('stats', bookIn('ne'))
    expect(texts(p)[0].text).toBe('तथ्याङ्कमा हाम्रो यात्रा')
    expect(texts(p).filter((t) => t.role === 'body').map((t) => t.text)).toEqual(['दिन', 'फोटो', 'टोली', '2 – 5 नोभेम्बर 2024'])
    expect(p.elements.find((e): e is StampEl => e.type === 'stamp')!.lines).toEqual(['समाप्त?'])
    expectRecordsAgree(p, 'ne')
  })

  test('packing list lines', () => {
    const p = build('packing', bookIn('de'))
    expect(texts(p)[0]).toMatchObject({ text: 'Was wir eingepackt haben', said: { key: 'specialTitle', args: ['packing'] } })
    const list = texts(p)[1]
    expect(list.text.split('\n')[0]).toBe('– Reisepass und Tickets')
    expect(list.text.split('\n')).toHaveLength(8)
    expect(list.said).toEqual({ key: 'packing' })
    expectRecordsAgree(build('packing', bookIn('ne')), 'ne')
    expect(texts(build('packing', bookIn('ne')))[1].text.split('\n')[0]).toBe('– राहदानी र टिकट')
  })

  test('crew awards', () => {
    const p = build('awards', bookIn('de'))
    expect(texts(p)[0].text).toBe('Crew-Auszeichnungen')
    const awards = texts(p).filter((t) => t.said?.key === 'award')
    expect(awards.map((t) => t.text)).toEqual(['Chefnavigator', 'Snack-Hüter', 'Frühaufsteher'])
    expect(awards.map((t) => t.said)).toEqual([0, 1, 2].map((i) => ({ key: 'award', args: [i] })))
    expectRecordsAgree(p, 'de')
    expect(texts(build('awards', bookIn('ne'))).filter((t) => t.said?.key === 'award')[0].text).toBe('बाटोको उस्ताद')
  })

  test('Best moments captions', () => {
    const p = build('moments', bookIn('de'))
    expect(texts(p)[0].text).toBe('Die schönsten Momente')
    const photos = p.elements.filter((e): e is PhotoEl => e.type === 'photo')
    expect(photos[0]).toMatchObject({ caption: 'Tag 1 · 2. Nov. 2024', captionSaid: { key: 'momentCaption', args: [1, '2024-11-02'] } })
    expectRecordsAgree(p, 'de')
    const ne = build('moments', bookIn('ne')).elements.filter((e): e is PhotoEl => e.type === 'photo')
    expect(ne[0].caption).toBe('दिन 1 · 2 नोभेम्बर 2024')
  })

  test('route map: title, route line and north letter', () => {
    const p = build('map', bookIn('de'))
    expect(texts(p)[0]).toMatchObject({ text: 'Unsere Route', said: { key: 'specialTitle', args: ['map'] } })
    const line = texts(p).find((t) => t.said?.key === 'routeLine')!
    expect(line.text).toBe('Etwa 3,4 km zwischen den Fotoorten')
    expect(texts(p).find((t) => t.said?.key === 'north')!.text).toBe('N')
    expectRecordsAgree(p, 'de')
    const ne = build('map', bookIn('ne'))
    expect(texts(ne).find((t) => t.said?.key === 'north')!.text).toBe('उ')
    expect(texts(ne).find((t) => t.said?.key === 'routeLine')!.text).toBe('फोटो खिचेका ठाउँहरूबीच करिब 3.4 km')
  })

  test('English special pages read as before and record too', () => {
    const b = bookIn('en')
    expect(texts(build('stats', b))[0]).toMatchObject({ text: 'Our trip in numbers', said: { key: 'specialTitle', args: ['stats'] } })
    expect(build('stats', b).elements.find((e): e is StampEl => e.type === 'stamp')!.lines).toEqual(['THE END?'])
    expect(texts(build('map', b)).find((t) => t.said?.key === 'routeLine')!.text).toBe('About 3.4 km between photo spots')
    expect(build('moments', b).elements.find((e): e is PhotoEl => e.type === 'photo')!.caption).toBe('Day 1 · 2 Nov 2024')
    for (const k of ['stats', 'packing', 'moments', 'awards', 'map'] as const) expectRecordsAgree(build(k, b), 'en')
  })

  test("every language's titles stay inside the safe box of a 6 × 6 inch book", () => {
    for (const lang of LANGS) {
      const b = bookIn(lang, { trim: { w: 152.4, h: 152.4, preset: 'custom' } })
      for (const k of ['stats', 'packing', 'moments', 'awards', 'map'] as const) {
        for (const side of ['left', 'right'] as const) {
          const s = safeBox(b, side)
          const t = texts(buildSpecial(k, b, its, side)[0]).find((e) => e.said?.key === 'specialTitle')!
          expect(t.text, `${lang} ${k}`).toBe(say(lang, { key: 'specialTitle', args: [k] }))
          expect(t.box.x).toBeGreaterThanOrEqual(s.x - 1e-9)
          expect(t.box.y).toBeGreaterThanOrEqual(s.y - 1e-9)
          expect(t.box.x + t.box.w).toBeLessThanOrEqual(s.x + s.w + 1e-9)
          expect(t.box.y + t.box.h).toBeLessThanOrEqual(s.y + s.h + 1e-9)
        }
      }
    }
  })
})

describe('Day details distance', () => {
  // Day 1 has two photos 3.4 km apart.
  const day1: MediaItem[] = [item('a', '2024-11-02T09:00:00', [27.7, 85.3]), item('b', '2024-11-02T12:00:00', [27.7 + 3.4 * KM_LAT, 85.3])]
  const b = (lang: LangId) => bookIn(lang, { picks: ['a', 'b'] })
  test('German writes 3,4 km and records it', () => {
    const el = newPiece('day', b('de'), pg('d1', 'content', 1), { x: 50, y: 50 }, day1)
    expect(el.fields.distance).toBe('3,4 km')
    expect(el.fieldsSaid?.distance?.key).toBe('distance')
    expect(say('de', el.fieldsSaid!.distance)).toBe('3,4 km')
    expect(say('en', el.fieldsSaid!.distance)).toBe('3.4 km')
  })
  test('English is unchanged', () => {
    expect(newPiece('day', b('en'), pg('d1', 'content', 1), { x: 50, y: 50 }, day1).fields.distance).toBe('3.4 km')
  })
})

describe("friends' notes in the book language", () => {
  const DATES = ['2024-11-03', '2024-11-04', '2024-11-05']
  const photo = (id: string, photoId: string): Element =>
    ({ id, type: 'photo', photoId, box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' })
  const notesBook = (lang: LangId): Book => ({
    ...newBook('Nepal', 'Atish'), ...(lang !== 'en' ? { lang: lang as Exclude<LangId, 'en'> } : {}),
    crew: [{ id: 'a', name: 'Asha' }],
    photos: DATES.map((d, i) => ({ id: `p${i + 1}`, relPath: `p${i + 1}.jpg`, size: 1, takenAt: `${d}T10:00:00` })), picks: ['p1', 'p2', 'p3'],
    pages: [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'),
      pg('d1', 'content', 1, [photo('e1', 'p1')]), pg('d2', 'content', 2, [photo('e2', 'p2')]), pg('d3', 'content', 3, [photo('e3', 'p3')]),
      pg('n1', 'notes'), pg('n2', 'notes'), pg('n3', 'notes'), pg('n4', 'notes'), pg('n5', 'notes'), pg('back', 'back')],
  })
  const file: NotesFile = {
    memberId: 'a', memberName: 'Asha', title: 'Nepal', days: DATES.map((date, i) => ({ date, label: `Day ${i + 1}` })),
    notes: { '2024-11-05': 'Last day', '2024-11-06': 'After you left' }, other: '',
  }
  const all = (b: Book) => b.pages.flatMap((p) => texts(p))

  test('German headings and the undated note, recorded', () => {
    const b = addFriendNotes(file, [])(notesBook('de'))
    const headings = all(b).filter((t) => t.role === 'friends-heading')
    expect(headings.map((t) => t.text)).toEqual(['Grüße von Freunden · Tag 3', 'Grüße von Freunden'])
    expect(headings.map((t) => t.said)).toEqual([{ key: 'friendsHeading', args: [3] }, { key: 'friendsHeading', args: [null] }])
    const notes = all(b).filter((t) => t.role === 'friend-note')
    expect(notes.map((t) => t.text)).toEqual(['Last day\n— Asha', '6. Nov.: After you left\n— Asha'])
    expect(notes[0].said).toBeUndefined()
    expect(notes[1].said).toEqual({ key: 'friendNoteUndated', args: ['2024-11-06', 'After you left', 'Asha'] })
    for (const p of b.pages) expectRecordsAgree(p, 'de')
  })

  test('Nepali and English', () => {
    const ne = all(addFriendNotes(file, [])(notesBook('ne'))).filter((t) => t.role === 'friends-heading')
    expect(ne.map((t) => t.text)).toEqual(['साथीहरूका सन्देश · दिन 3', 'साथीहरूका सन्देश'])
    const en = all(addFriendNotes(file, [])(notesBook('en')))
    expect(en.filter((t) => t.role === 'friends-heading').map((t) => t.text)).toEqual(['Notes from friends · Day 3', 'Notes from friends'])
    expect(en.filter((t) => t.role === 'friend-note').map((t) => t.text)[1]).toBe('6 Nov: After you left\n— Asha')
  })

  test('an undated note split over pages records nothing', () => {
    const long = Array.from({ length: 1500 }, (_, i) => `word${i}`).join(' ')
    const b = addFriendNotes({ ...file, notes: { '2024-11-06': long } }, [])(notesBook('de'))
    const notes = all(b).filter((t) => t.role === 'friend-note')
    expect(notes.length).toBeGreaterThan(1)
    expect(notes.every((t) => t.said === undefined)).toBe(true)
  })
})

describe('new pieces in the book language', () => {
  const centre = { x: 50, y: 50 }
  const day2 = pg('d2', 'content', 2)
  test('German sample text and date, recorded', () => {
    const b = bookIn('de', { pages: [pg('c', 'cover'), day2] })
    const t = newPiece('ticket', b, day2, centre)
    expect(t.fields).toMatchObject({ title: 'Zug', place: 'Kathmandu', date: '3. Nov. 2024', number: '042' })
    expect(t.fieldsSaid).toEqual({ title: { key: 'pieceSample', args: ['train'] }, date: { key: 'pieceDate', args: ['2024-11-03'] } })
    const pc = newPiece('postcard', b, day2, centre)
    expect(pc.fields).toMatchObject({ message: 'Schade, dass du nicht hier bist!', to: 'Alle zu Hause' })
    expect(pc.fieldsSaid).toEqual({ message: { key: 'pieceSample', args: ['wish'] }, to: { key: 'pieceSample', args: ['everyone'] } })
    expect(newPiece('tag', b, day2, centre)).toMatchObject({ fields: { from: 'Zuhause' }, fieldsSaid: { from: { key: 'pieceSample', args: ['home'] } } })
    expect(newPiece('boarding', b, day2, centre).fieldsSaid).toEqual({ date: { key: 'pieceDate', args: ['2024-11-03'] } })
    // Weather and mood are keys drawn in the language, not recorded words.
    const d = newPiece('day', b, day2, centre)
    expect(d.fields).toMatchObject({ weather: 'sunny', mood: 'happy' })
    expect(d.fieldsSaid).toBeUndefined()
  })

  test('Nepali and English samples', () => {
    const ne = bookIn('ne', { pages: [pg('c', 'cover'), day2] })
    expect(newPiece('ticket', ne, day2, centre).fields).toMatchObject({ title: 'रेल', date: '3 नोभेम्बर 2024' })
    expect(newPiece('postcard', ne, day2, centre).fields).toMatchObject({ message: 'तिमी पनि यहाँ भए हुन्थ्यो!', to: 'घरमा सबैलाई' })
    const en = bookIn('en', { pages: [pg('c', 'cover'), day2] })
    expect(newPiece('ticket', en, day2, centre).fields).toMatchObject({ title: 'Train', date: '3 Nov 2024' })
    expect(newPiece('tag', en, day2, centre).fields.from).toBe('Home')
  })

  test('a German day piece draws its weather and mood in German', () => {
    const el: PieceEl = { id: 'k', type: 'piece', box: { x: 0, y: 0, w: 70, h: 34 }, rotation: 0, kind: 'day', fields: { place: 'Pokhara', weather: 'partly', mood: 'loved' }, color: '#000000' }
    const words = (lang: LangId) => pieceParts(el, 'diary', lang).flatMap((p: Part) => (p.shape === 'slot' ? [p.text] : []))
    expect(words('de')).toEqual(['Pokhara', 'Teils bewölkt', 'Begeistert'])
    expect(words('ne')).toEqual(['Pokhara', 'आंशिक बदली', 'धेरै मन पर्यो'])
    expect(words('en')).toEqual(['Pokhara', 'Partly cloudy', 'Loved it'])
  })

  test('weather and mood records are dropped on read (they follow the language when drawn)', () => {
    const el: PieceEl = {
      id: 'k', type: 'piece', box: { x: 0, y: 0, w: 70, h: 34 }, rotation: 0, kind: 'day', fields: { weather: 'sunny', distance: '3 km' }, color: '#000000',
      fieldsSaid: { weather: { key: 'pieceSample', args: ['home'] }, mood: { key: 'pieceSample', args: ['home'] }, distance: { key: 'distance', args: [3] } } as Record<string, Said>,
    }
    const b = { ...bookIn('de'), pages: [pg('x', 'content', undefined, [el])] }
    const read = fromJson(toJson(b)).pages[0].elements[0] as PieceEl
    expect(read.fieldsSaid).toEqual({ distance: { key: 'distance', args: [3] } })
  })
})

describe('the QR caption', () => {
  test("every language's caption passes cleanQrCaption unchanged", () => {
    for (const lang of LANGS) expect(cleanQrCaption(say(lang, { key: 'qrCaption' }))).toBe(say(lang, { key: 'qrCaption' }))
  })
  test('recorded when inserted as the book language wrote it, not when edited', () => {
    expect(newQrEl('https://x.y', 'Zum Ansehen scannen', { x: 50, y: 50 }, 'de')).toMatchObject({ caption: 'Zum Ansehen scannen', captionSaid: { key: 'qrCaption' } })
    expect('captionSaid' in newQrEl('https://x.y', 'Unser Video', { x: 50, y: 50 }, 'de')).toBe(false)
    expect('captionSaid' in newQrEl('https://x.y', 'Scan to watch', { x: 50, y: 50 }, 'de')).toBe(false)
    expect(newQrEl('https://x.y', 'Scan to watch', { x: 50, y: 50 }, 'en').captionSaid).toEqual({ key: 'qrCaption' })
  })
})

// ---------------------------------------------------------------------------------------------------------------
// The PDF

const buf = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts: Record<FontId, ArrayBuffer> = {
  caveat: buf('public/fonts/Caveat-VariableFont_wght.ttf'),
  kalam: buf('public/fonts/Kalam-Regular.ttf'),
  'special-elite': buf('public/fonts/SpecialElite-Regular.ttf'),
  'patrick-hand': buf('public/fonts/PatrickHand-Regular.ttf'),
  shadows: buf('public/fonts/ShadowsIntoLight-Regular.ttf'),
  amatic: buf('public/fonts/AmaticSC-Bold.ttf'),
  playfair: buf('public/fonts/PlayfairDisplay-VariableFont_wght.ttf'),
  nunito: buf('public/fonts/Nunito-VariableFont_wght.ttf'),
}
function deps(events: TraceEvent[]): ExportDeps {
  const loadImage = vi.fn(async (photoId: string, _c: unknown, px: { w: number; h: number }) =>
    photoId === 'gone' ? null : new Uint8Array(await sharp({ create: { width: px.w, height: px.h, channels: 3, background: '#4a7' } }).jpeg().toBuffer()))
  const loadSticker = vi.fn(async (id: string) => ({ kind: 'svg' as const, text: readFileSync(`public/stickers/${id.slice(3)}.svg`, 'utf8') }))
  return { loadImage, loadSticker, fonts, trace: (e) => events.push(e) }
}
function pdfBook(lang: LangId): Book {
  const b = { ...newBook('Langtang 2024', 'Atish'), ...(lang !== 'en' ? { lang: lang as Exclude<LangId, 'en'> } : {}) }
  b.photos = [{ id: 'p1', relPath: 'a.jpg', size: 1, takenAt: null }, { id: 'gone', relPath: 'b.jpg', size: 1, takenAt: null }]
  b.crew = [{ id: 'a', name: 'Asha' }]
  const full = { x: 0, y: 0, w: 1, h: 1 }
  b.pages = [
    pg('cover', 'cover', undefined, [{ id: 't', type: 'text', box: { x: 20, y: 20, w: 160, h: 25 }, rotation: 0, text: 'Langtang', font: 'caveat', sizePt: 48, color: '#000000', align: 'center', role: 'title' }]),
    pg('c', 'content', 1, [{ id: 'lost', type: 'photo', box: { x: 20, y: 110, w: 60, h: 45 }, rotation: 0, photoId: 'gone', crop: full, frame: 'none' }]),
    pg('c2', 'content', 2), pg('back', 'back'),
  ]
  return b
}
const traced = (events: TraceEvent[]) => events.flatMap((e) => (e.type === 'text' && e.text ? [e.text] : []))

describe('PDF-time words', () => {
  test('German: the friend-copy line and the missing photo', async () => {
    const events: TraceEvent[] = []
    const b = pdfBook('de')
    await buildPdf(b, { quality: 'screen', coverMode: 'same-pdf', perPerson: true, includePlainCopy: true }, deps(events), b.crew[0])
    expect(traced(events)).toContain('Exemplar von Asha')
    expect(traced(events)).toContain('Foto fehlt')
    expect(traced(events)).not.toContain('Photo missing')
  })

  test('Nepali and English', async () => {
    const ne: TraceEvent[] = []
    const b = pdfBook('ne')
    await buildPdf(b, { quality: 'screen', coverMode: 'same-pdf', perPerson: true, includePlainCopy: true }, deps(ne), b.crew[0])
    expect(traced(ne)).toContain('Ashaको प्रति')
    expect(traced(ne)).toContain('फोटो भेटिएन')
    const en: TraceEvent[] = []
    await buildPdf(pdfBook('en'), { quality: 'screen', coverMode: 'same-pdf', perPerson: true, includePlainCopy: true }, deps(en), b.crew[0])
    expect(traced(en)).toContain("Asha's copy")
    expect(traced(en)).toContain('Photo missing')
  })

  test('the volume line', () => {
    const pages = [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'),
      ...Array.from({ length: 36 }, (_, i) => pg(`c${i}`, 'content', Math.floor(i / 4) + 1)), pg('back', 'back')]
    const line = (lang: LangId) => {
      const b = { ...pdfBook(lang), pages }
      return volumePages(b, pages, 2).map((v) => texts(v[0]).at(-1)!.text)
    }
    expect(line('de')).toEqual(['Band 1 · Tage 1–4', 'Band 2 · Tage 5–9'])
    expect(line('ne')).toEqual(['खण्ड 1 · दिन 1–4', 'खण्ड 2 · दिन 5–9'])
    expect(line('en')).toEqual(['Volume 1 · Days 1–4', 'Volume 2 · Days 5–9'])
  })
})
