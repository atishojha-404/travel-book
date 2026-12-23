// Travel pieces (ticket, boarding pass, postcard, luggage tag, day details): the constants, the example
// values a new piece starts with, and the one layout both the editor and the PDF draw. Nothing here needs React
// or the fonts: text is described as slots, fitted later.
import { dayPlace, mostCommonPlace } from './dayPlace'
import { WORDS, langOf, say, type LangId, type SampleKind, type Said } from './lang'
import { dayLegKm, labelledKm } from './layout/dayRoute'
import { routePoints } from './layout/routeMap'
import { dayOf, groupByDay, type MediaItem } from './media'
import { placeFor } from './placeText'
import { uid, type Book, type FontId, type Page, type PieceEl, type PieceKind, type StyleId } from './model'
import { FONT_SCALE, STYLES } from './styles'

export const PIECE_LABEL: Record<PieceKind, string> = {
  ticket: 'Ticket', boarding: 'Boarding pass', postcard: 'Postcard', tag: 'Luggage tag', day: 'Day details',
}

/** Default size in mm; the aspect ratio stays locked. */
export const PIECE_SIZE: Record<PieceKind, { w: number; h: number }> = {
  ticket: { w: 70, h: 32 }, boarding: { w: 96, h: 40 }, postcard: { w: 90, h: 60 }, tag: { w: 40, h: 70 }, day: { w: 70, h: 34 },
}

export const PIECE_FIELDS: Record<PieceKind, { key: string; label: string }[]> = {
  ticket: [{ key: 'title', label: 'What' }, { key: 'place', label: 'Place' }, { key: 'date', label: 'Date' }, { key: 'number', label: 'Number' }],
  boarding: [
    { key: 'from', label: 'From' }, { key: 'to', label: 'To' }, { key: 'flight', label: 'Flight' },
    { key: 'seat', label: 'Seat' }, { key: 'date', label: 'Date' }, { key: 'name', label: 'Name' },
  ],
  postcard: [{ key: 'place', label: 'Place' }, { key: 'message', label: 'Message' }, { key: 'to', label: 'To' }],
  tag: [{ key: 'name', label: 'Name' }, { key: 'from', label: 'From' }, { key: 'to', label: 'To' }],
  day: [{ key: 'place', label: 'Place' }, { key: 'weather', label: 'Weather' }, { key: 'mood', label: 'Mood' }, { key: 'distance', label: 'Distance' }],
}

export interface PieceChoice { id: string; label: string; twemoji: string }
export const WEATHER: PieceChoice[] = [
  { id: 'sunny', label: 'Sunny', twemoji: '2600' },
  { id: 'partly', label: 'Partly cloudy', twemoji: '26c5' },
  { id: 'cloudy', label: 'Cloudy', twemoji: '2601' },
  { id: 'rain', label: 'Rain', twemoji: '1f327' },
  { id: 'snow', label: 'Snow', twemoji: '2744' },
  { id: 'windy', label: 'Windy', twemoji: '1f32c' },
]
export const MOOD: PieceChoice[] = [
  { id: 'happy', label: 'Happy', twemoji: '1f600' },
  { id: 'loved', label: 'Loved it', twemoji: '1f60d' },
  { id: 'tired', label: 'Tired', twemoji: '1f634' },
  { id: 'party', label: 'Celebrating', twemoji: '1f973' },
  { id: 'exhausted', label: 'Worn out', twemoji: '1f62b' },
  { id: 'thoughtful', label: 'Thoughtful', twemoji: '1f914' },
]

/** Day N's date ('YYYY-MM-DD') = the trip's first date + (N-1) days, by calendar arithmetic (no timezone). Only a
 * guess: book days count only dates with picked photos, so a gap in the trip or an unpicked first photo breaks it. */
function dayDate(start: string, day: number): string {
  const [y, m, d] = start.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + day - 1))
  const p = (n: number) => String(n).padStart(2, '0')
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`
}

/**
 * The real date ('YYYY-MM-DD') of book day `day`, as the day line shows it, or null when nothing says. First the most
 * common date among the photos on that day's pages (corrected by the camera offsets when the media items are known,
 * as `groupByDay` does) that have one of their own; then among the picks there with a day from their name or set by hand
 * (a photo placed by hand on a page may have been sent on another day); then that day among the picks grouped by date, which is how auto-layout numbers the days.
 */
export function realDayDate(book: Book, day: number, items: MediaItem[]): string | null {
  const byId = new Map(items.map((i) => [i.id, i]))
  const taken = new Map(book.photos.map((p) => [p.id, p.takenAt]))
  const picks = new Set(book.picks)
  const own: string[] = [], given: string[] = []
  for (const p of book.pages) for (const e of p.day === day ? p.elements : []) {
    if (e.type !== 'photo') continue
    const item = byId.get(e.photoId)
    const at = item ? dayOf(item, book.cameraOffsetsMin) : taken.get(e.photoId)?.slice(0, 10)
    if (!at) continue
    if (!item || item.takenAt) own.push(at)
    else if (picks.has(item.id)) given.push(at)
  }
  const fromPages = mostCommonPlace(own) ?? mostCommonPlace(given) // the most common string; ties go to page order
  if (fromPages) return fromPages
  const group = groupByDay(items.filter((i) => picks.has(i.id)), book.cameraOffsetsMin).find((g) => g.day === day)
  return group && group.date !== 'undated' ? group.date : null
}

/** The date ('YYYY-MM-DD') a new piece on this page shows: the day page's real date, else the trip's first date, else ''. */
function exampleDate(book: Book, page: Page, items: MediaItem[]): string {
  if (page.day !== undefined) {
    const iso = realDayDate(book, page.day, items)
    if (iso) return iso
  }
  if (!book.dateRange) return ''
  return page.day !== undefined ? dayDate(book.dateRange[0], page.day) : book.dateRange[0]
}

/** What a piece's sample words say, by field (its date when `iso` is given); codes, numbers and names are not words. */
function sampleSaid(kind: PieceKind, iso: string): Record<string, Said> {
  const sample = (which: SampleKind): Said => ({ key: 'pieceSample', args: [which] })
  const date: Record<string, Said> = iso ? { date: { key: 'pieceDate', args: [iso] } } : {}
  switch (kind) {
    case 'ticket': return { title: sample('train'), ...date }
    case 'boarding': return date
    case 'postcard': return { message: sample('wish'), to: sample('everyone') }
    case 'tag': return { from: sample('home') }
    case 'day': return {}
  }
}

/**
 * The example text of a piece (before any prefill) in the book's language, its date on `iso` ('YYYY-MM-DD') when
 * given; only tickets and postcards have a sample place.
 */
export function sampleFields(kind: PieceKind, book: Book, iso = ''): Record<string, string> {
  const lang = langOf(book)
  const w = Object.fromEntries(Object.entries(sampleSaid(kind, iso)).map(([k, s]) => [k, say(lang, s)]))
  const date = w.date ?? ''
  const all: Record<string, string> = (() => {
    switch (kind) {
      case 'ticket': return { title: w.title, place: 'Kathmandu', date, number: '042' }
      case 'boarding': return { from: 'KTM', to: 'PKR', flight: 'YT 671', seat: '12A', date, name: book.author }
      case 'postcard': return { place: book.title, message: w.message, to: w.to }
      case 'tag': return { name: book.author, from: w.from, to: book.title }
      case 'day': return { weather: 'sunny', mood: 'happy' }
    }
  })()
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== ''))
}

/** Sample text, with the page's own place in place of the sample one for ticket, postcard and day pieces. */
function exampleFields(kind: PieceKind, book: Book, page: Page, iso: string): Record<string, string> {
  const fields = sampleFields(kind, book, iso)
  const place = page.day !== undefined && (kind === 'ticket' || kind === 'postcard' || kind === 'day') ? dayPlace(book, page.day) : null
  // The place slot is set in the style's heading font; fold the name when that font lacks accents.
  return place ? { ...fields, place: placeFor(place, STYLES[book.theme].headingFont) } : fields
}

/**
 * A new piece centred on `centre`, at its default size, with example text in the book's language (recorded in
 * `fieldsSaid`, so a language change can rewrite it) and the style's accent.
 */
export function newPiece(kind: PieceKind, book: Book, page: Page, centre: { x: number; y: number }, items: MediaItem[] = []): PieceEl {
  const { w, h } = PIECE_SIZE[kind]
  const iso = exampleDate(book, page, items)
  const fields = exampleFields(kind, book, page, iso)
  const said = sampleSaid(kind, iso)
  // A day piece starts with how far the day travelled, when the route says.
  if (kind === 'day' && page.day !== undefined && items.length) {
    const km = dayLegKm(routePoints(book, items), page.day)
    if (labelledKm(km)) {
      said.distance = { key: 'distance', args: [km] }
      fields.distance = say(langOf(book), said.distance)
    }
  }
  // Only the words the piece shows as the app wrote them (a prefilled place or a blank field is not recorded).
  const fieldsSaid = Object.fromEntries(Object.entries(said).filter(([k, s]) => fields[k] !== undefined && fields[k] === say(langOf(book), s)))
  return {
    id: uid(), type: 'piece', box: { x: centre.x - w / 2, y: centre.y - h / 2, w, h }, rotation: 0, kind,
    fields, color: STYLES[book.theme].stamp[0], ...(Object.keys(fieldsSaid).length ? { fieldsSaid } : {}),
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Layout. Each kind is drawn at its default size in mm and the result is scaled to the element's box, so a piece
// scales as a whole: lengths across by box.w / default w, down by box.h / default h, and line widths and text by
// the width ratio (the aspect is locked, so the two agree).

interface Pt { x: number; y: number }
interface Rect { x: number; y: number; w: number; h: number }
type Align = 'left' | 'center' | 'right'

export type Part =
  | { shape: 'rect'; box: Rect; radius: number; fill?: string; stroke?: string; strokeW?: number; dash?: number[] }
  /** `d` is an SVG path in mm, absolute M / L / C / Z only, so every number pair is a point. */
  | { shape: 'path'; d: string; fill?: string; stroke?: string; strokeW?: number; dash?: number[] }
  | { shape: 'line'; from: Pt; to: Pt; stroke: string; strokeW: number; dash?: number[] }
  | { shape: 'circle'; centre: Pt; r: number; fill?: string; stroke?: string; strokeW?: number }
  /** `twemoji` is the codepoint file name, e.g. '2708'; `icon()` gives its sticker id. */
  | { shape: 'icon'; box: Rect; twemoji: string }
  /** `key` is the field a slot shows (absent for fixed labels such as 'NO.'). */
  | { shape: 'slot'; box: Rect; text: string; font: FontId; sizeMm: number; maxLines: number; align: Align; color: string; key?: string }

/** The bundled sticker id of a Twemoji file name. */
export const icon = (id: string): string => `tw:${id}`

/** `hex` mixed toward white: 0 keeps it, 1 is white. */
export function tint(hex: string, amount: number): string {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return '#' + c.map((v) => Math.round(v + (255 - v) * amount).toString(16).padStart(2, '0')).join('')
}

// A path at default size: commands with absolute points, turned into `d` once scaled.
type Cmd = ['M' | 'L', number, number] | ['C', number, number, number, number, number, number] | ['Z']
type Draft = Exclude<Part, { shape: 'path' }> | { shape: 'path'; cmds: Cmd[]; fill?: string; stroke?: string; strokeW?: number; dash?: number[] }

const K = 0.5523 // cubic Bézier handle for a quarter circle
const WHITE = '#ffffff'
const CREAM = '#fbf6ea'
const EDGE = 0.4 // card outline width; outlines sit half a stroke inside the edge

/** A rounded rectangle as path commands; top and bottom corners can differ (0 = square). */
function roundRect(x: number, y: number, w: number, h: number, rTop: number, rBottom: number): Cmd[] {
  const r = rTop, b = rBottom
  return [
    ['M', x + r, y], ['L', x + w - r, y], ['C', x + w - r + r * K, y, x + w, y + r - r * K, x + w, y + r],
    ['L', x + w, y + h - b], ['C', x + w, y + h - b + b * K, x + w - b + b * K, y + h, x + w - b, y + h],
    ['L', x + b, y + h], ['C', x + b - b * K, y + h, x, y + h - b + b * K, x, y + h - b],
    ['L', x, y + r], ['C', x, y + r - r * K, x + r - r * K, y, x + r, y], ['Z'],
  ]
}

/** Half-circle notch of radius r centred on (cx, y), bulging in direction dir (+1 down, -1 up), from left to right or back. */
function notch(cx: number, y: number, r: number, dir: 1 | -1, leftToRight: boolean): Cmd[] {
  const d = r * dir, k = r * K
  return leftToRight
    ? [['L', cx - r, y], ['C', cx - r, y + d * K, cx - k, y + d, cx, y + d], ['C', cx + k, y + d, cx + r, y + d * K, cx + r, y]]
    : [['L', cx + r, y], ['C', cx + r, y + d * K, cx + k, y + d, cx, y + d], ['C', cx - k, y + d, cx - r, y + d * K, cx - r, y]]
}

interface Fonts { heading: FontId; body: FontId; ink: string }

/** A text slot; `big` picks the heading font. Size is in Caveat-equivalent mm, multiplied by the font's scale. */
function slot(f: Fonts, box: Rect, text: string, big: boolean, size: number, opts: { maxLines?: number; align?: Align; color?: string; key?: string } = {}): Draft {
  const font = big ? f.heading : f.body
  return {
    shape: 'slot', box, text, font, sizeMm: size * FONT_SCALE[font], maxLines: opts.maxLines ?? 1, align: opts.align ?? 'left', color: opts.color ?? f.ink,
    ...(opts.key !== undefined ? { key: opts.key } : {}),
  }
}

/** Slots for field values; an empty value draws nothing. */
const field = (f: Fonts, el: PieceEl, key: string, box: Rect, big: boolean, size: number, opts?: Parameters<typeof slot>[5]): Draft[] => {
  const text = el.fields[key] ?? ''
  return text === '' ? [] : [slot(f, box, text, big, size, { ...opts, key })]
}

function ticket(el: PieceEl, f: Fonts): Draft[] {
  const { w, h } = PIECE_SIZE.ticket, i = EDGE / 2, r = 1.5, stub = 52, n = 3
  const card: Cmd[] = [
    ['M', i + r, i], ...notch(stub, i, n, 1, true), ['L', w - i - r, i], ['C', w - i - r + r * K, i, w - i, i + r - r * K, w - i, i + r],
    ['L', w - i, h - i - r], ['C', w - i, h - i - r + r * K, w - i - r + r * K, h - i, w - i - r, h - i],
    ...notch(stub, h - i, n, -1, false), ['L', i + r, h - i], ['C', i + r - r * K, h - i, i, h - i - r + r * K, i, h - i - r],
    ['L', i, i + r], ['C', i, i + r - r * K, i + r - r * K, i, i + r, i], ['Z'],
  ]
  return [
    { shape: 'path', cmds: card, fill: tint(el.color, 0.86), stroke: el.color, strokeW: EDGE },
    { shape: 'rect', box: { x: 3, y: 3, w: stub - 6, h: h - 6 }, radius: 0.8, stroke: tint(el.color, 0.4), strokeW: 0.3 },
    { shape: 'line', from: { x: stub, y: n + 1.5 }, to: { x: stub, y: h - n - 1.5 }, stroke: el.color, strokeW: 0.35, dash: [1.2, 0.9] },
    // Title and place have room for two lines at 90% (diary): a long name wraps before it shrinks much.
    ...field(f, el, 'title', { x: 5, y: 3.8, w: stub - 10.5, h: 13.2 }, true, 6.2, { maxLines: 2 }),
    ...field(f, el, 'place', { x: 5, y: 17, w: stub - 10.5, h: 7.6 }, true, 3.6, { maxLines: 2 }),
    ...field(f, el, 'date', { x: 5, y: 24.6, w: stub - 10.5, h: 3.8 }, false, 3.1),
    slot(f, { x: stub + 2, y: 9, w: w - stub - 4, h: 3.5 }, 'NO.', false, 2.4, { align: 'center' }),
    ...field(f, el, 'number', { x: stub + 2, y: 13, w: w - stub - 4, h: 8 }, false, 5.5, { align: 'center' }),
  ]
}

function boarding(el: PieceEl, f: Fonts): Draft[] {
  const { w, h } = PIECE_SIZE.boarding, i = EDGE / 2, r = 2, band = 9, strip = 84
  const bars = [0.5, 0.25, 0.8, 0.3, 0.25, 0.6, 0.35, 0.9, 0.25, 0.5, 0.3, 0.7, 0.25, 0.45, 0.8, 0.3, 0.55, 0.25, 0.7, 0.35]
  const barParts: Draft[] = []
  for (let k = 0, y = band + 3.5; y + bars[k % bars.length] <= h - 3; k++) {
    const t = bars[k % bars.length]
    barParts.push({ shape: 'rect', box: { x: strip + 2.5, y, w: w - strip - 5.5, h: t }, radius: 0, fill: f.ink })
    y += t + (k % 3 === 0 ? 0.55 : 0.35)
  }
  const cell = (x: number, cw: number, label: string, key: string): Draft[] => [
    slot(f, { x, y: 27, w: cw, h: 3 }, label, false, 2.2),
    ...field(f, el, key, { x, y: 30.5, w: cw, h: 5.5 }, false, 3.8),
  ]
  return [
    { shape: 'rect', box: { x: i, y: i, w: w - EDGE, h: h - EDGE }, radius: r, fill: WHITE },
    { shape: 'path', cmds: roundRect(i, i, w - EDGE, band - i, r, 0), fill: el.color },
    { shape: 'rect', box: { x: i, y: i, w: w - EDGE, h: h - EDGE }, radius: r, stroke: tint(el.color, 0.3), strokeW: EDGE },
    slot(f, { x: 5, y: 1.5, w: 60, h: 6.5 }, 'BOARDING PASS', true, 5, { color: WHITE }),
    ...field(f, el, 'from', { x: 5, y: 12, w: 29, h: 12 }, true, 9.5),
    { shape: 'icon', box: { x: 36, y: 14, w: 8, h: 8 }, twemoji: '2708' },
    ...field(f, el, 'to', { x: 47, y: 12, w: 34, h: 12 }, true, 9.5),
    { shape: 'line', from: { x: 5, y: 25.5 }, to: { x: strip - 3, y: 25.5 }, stroke: tint(el.color, 0.5), strokeW: 0.25 },
    ...cell(5, 15, 'FLIGHT', 'flight'), ...cell(21, 11, 'SEAT', 'seat'), ...cell(33, 17, 'DATE', 'date'), ...cell(51, 30, 'NAME', 'name'),
    { shape: 'line', from: { x: strip, y: band + 2.5 }, to: { x: strip, y: h - 2.5 }, stroke: tint(el.color, 0.3), strokeW: 0.3, dash: [1, 0.8] },
    ...barParts,
  ]
}

function postcard(el: PieceEl, f: Fonts): Draft[] {
  const { w, h } = PIECE_SIZE.postcard, i = 0.3, split = 54
  const sx = w - 18, sy = 5, sw = 13, sh = 15
  const lines = [36, 44, 52].map((ly): Draft => ({ shape: 'line', from: { x: split + 4, y: ly }, to: { x: w - 5, y: ly }, stroke: tint(f.ink, 0.55), strokeW: 0.25 }))
  return [
    { shape: 'rect', box: { x: i, y: i, w: w - 2 * i, h: h - 2 * i }, radius: 1, fill: CREAM, stroke: el.color, strokeW: 2 * i },
    { shape: 'rect', box: { x: 2, y: 2, w: w - 4, h: h - 4 }, radius: 0.5, stroke: tint(el.color, 0.45), strokeW: 0.25 },
    slot(f, { x: 5, y: 5, w: split - 9, h: 5 }, 'Greetings from', false, 3.6),
    ...field(f, el, 'place', { x: 5, y: 10, w: split - 9, h: 18 }, true, 8, { maxLines: 2 }),
    ...field(f, el, 'message', { x: 5, y: 30, w: split - 9, h: 25 }, false, 3.8, { maxLines: 4 }),
    { shape: 'line', from: { x: split, y: 6 }, to: { x: split, y: h - 6 }, stroke: tint(f.ink, 0.45), strokeW: 0.3, dash: [1.2, 0.9] },
    { shape: 'rect', box: { x: sx, y: sy, w: sw, h: sh }, radius: 0, fill: tint(el.color, 0.75), stroke: el.color, strokeW: 0.6, dash: [0.6, 0.5] },
    { shape: 'rect', box: { x: sx + 1.6, y: sy + 1.6, w: sw - 3.2, h: sh - 3.2 }, radius: 0, fill: el.color },
    ...lines,
    ...field(f, el, 'to', { x: split + 4, y: 30, w: w - split - 9, h: 5.5 }, false, 3.8),
  ]
}

function tag(el: PieceEl, f: Fonts): Draft[] {
  const { w, h } = PIECE_SIZE.tag, i = EDGE / 2, cut = 9, r = 1.5
  const shape: Cmd[] = [
    ['M', i + cut, i], ['L', w - i - cut, i], ['L', w - i, i + cut], ['L', w - i, h - i - r],
    ['C', w - i, h - i - r + r * K, w - i - r + r * K, h - i, w - i - r, h - i], ['L', i + r, h - i],
    ['C', i + r - r * K, h - i, i, h - i - r + r * K, i, h - i - r], ['L', i, i + cut], ['Z'],
  ]
  const entry = (y: number, label: string, key: string): Draft[] => [
    slot(f, { x: 4, y, w: w - 8, h: 3.5 }, label, false, 2.6),
    ...field(f, el, key, { x: 4, y: y + 4, w: w - 8, h: 7 }, false, 4.6),
    { shape: 'line', from: { x: 4, y: y + 11.5 }, to: { x: w - 4, y: y + 11.5 }, stroke: tint(el.color, 0.3), strokeW: 0.3 },
  ]
  return [
    { shape: 'path', cmds: shape, fill: tint(el.color, 0.8), stroke: el.color, strokeW: EDGE },
    { shape: 'circle', centre: { x: w / 2, y: 9 }, r: 4, fill: tint(el.color, 0.35) },
    { shape: 'circle', centre: { x: w / 2, y: 9 }, r: 2.2, fill: WHITE, stroke: el.color, strokeW: 0.3 },
    ...entry(19, 'NAME', 'name'), ...entry(36, 'FROM', 'from'), ...entry(53, 'TO', 'to'),
  ]
}

const choiceOf = (list: PieceChoice[], id: string | undefined) => list.find((c) => c.id === id)

function day(el: PieceEl, f: Fonts, lang: LangId): Draft[] {
  // The place row is taller, so a two-line place still prints at 80% or more; the other rows share the rest.
  const { w, h } = PIECE_SIZE.day, i = EDGE / 2, top = 2.5, placeH = 8.5, rowH = 6.9
  const weather = choiceOf(WEATHER, el.fields.weather), mood = choiceOf(MOOD, el.fields.mood)
  const rows: { key: string; twemoji: string; text: string; big: boolean; maxLines: number }[] = []
  if (el.fields.place) rows.push({ key: 'place', twemoji: '1f4cd', text: el.fields.place, big: true, maxLines: 2 })
  // Weather and mood are kept as keys and named in the book's language as they are drawn.
  if (weather) rows.push({ key: 'weather', twemoji: weather.twemoji, text: WORDS[lang].weather[weather.id] ?? weather.label, big: false, maxLines: 1 })
  if (mood) rows.push({ key: 'mood', twemoji: mood.twemoji, text: WORDS[lang].mood[mood.id] ?? mood.label, big: false, maxLines: 1 })
  if (el.fields.distance) rows.push({ key: 'distance', twemoji: '1f97e', text: el.fields.distance, big: false, maxLines: 1 })
  return [
    { shape: 'rect', box: { x: i, y: i, w: w - EDGE, h: h - EDGE }, radius: 1.5, fill: WHITE, stroke: el.color, strokeW: EDGE },
    { shape: 'rect', box: { x: 1.6, y: 1.6, w: w - 3.2, h: h - 3.2 }, radius: 0.8, stroke: tint(el.color, 0.6), strokeW: 0.25 },
    ...rows.flatMap((row, k): Draft[] => {
      const rh = row.key === 'place' ? placeH : rowH
      const y = top + rows.slice(0, k).reduce((sum, r) => sum + (r.key === 'place' ? placeH : rowH), 0)
      return [
        { shape: 'icon', box: { x: 4.5, y: y + (rh - 5.25) / 2, w: 5.25, h: 5.25 }, twemoji: row.twemoji },
        slot(f, { x: 12, y, w: w - 16, h: rh }, row.text, row.big, row.big ? 4.6 : 4.2, { maxLines: row.maxLines, key: row.key }),
      ]
    }),
  ]
}

const LAYOUT: Record<PieceKind, (el: PieceEl, f: Fonts, lang: LangId) => Draft[]> = { ticket, boarding, postcard, tag, day }

const num = (n: number) => String(Math.round(n * 1000) / 1000)

function scale(p: Draft, sx: number, sy: number): Part {
  const s = sx
  const box = (b: Rect): Rect => ({ x: b.x * sx, y: b.y * sy, w: b.w * sx, h: b.h * sy })
  const pt = (q: Pt): Pt => ({ x: q.x * sx, y: q.y * sy })
  const lines = <T extends { strokeW?: number; dash?: number[] }>(q: T): T => ({
    ...q, ...(q.strokeW !== undefined ? { strokeW: q.strokeW * s } : {}), ...(q.dash ? { dash: q.dash.map((v) => v * s) } : {}),
  })
  switch (p.shape) {
    case 'rect': return lines({ ...p, box: box(p.box), radius: p.radius * s })
    case 'line': return lines({ ...p, from: pt(p.from), to: pt(p.to) })
    case 'circle': return lines({ ...p, centre: pt(p.centre), r: p.r * s })
    case 'icon': return { ...p, box: box(p.box) }
    case 'slot': return { ...p, box: box(p.box), sizeMm: p.sizeMm * s }
    case 'path': {
      const { cmds, ...rest } = p
      const d = cmds.map(([c, ...v]) => c + v.map((n, k) => num(n * (k % 2 === 0 ? sx : sy))).join(' ')).join(' ')
      return lines({ ...rest, d })
    }
  }
}

/**
 * The parts a piece is drawn from, in drawing order: mm relative to the piece's top-left, y down. Fonts and ink
 * come from the book's style; the accent from the piece; the weather and mood names from the book's language (the
 * fixed labels such as BOARDING PASS stay English, as real travel papers print them). Empty fields leave their
 * slot out (Day details hides the whole row and moves the rest up).
 */
export function pieceParts(el: PieceEl, theme: StyleId, lang: LangId = 'en'): Part[] {
  const st = STYLES[theme]
  const size = PIECE_SIZE[el.kind]
  const sx = el.box.w / size.w, sy = el.box.h / size.h
  return LAYOUT[el.kind](el, { heading: st.headingFont, body: st.bodyFont, ink: st.ink }, lang).map((p) => scale(p, sx, sy))
}
