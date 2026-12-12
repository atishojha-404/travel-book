// Travel pieces (ticket, boarding pass, postcard, luggage tag, day details): the constants and the example
// values a new piece starts with. No layout here yet, and nothing that needs React or the fonts.
import { shortDate } from './dates'
import { uid, type Book, type Page, type PieceEl, type PieceKind } from './model'
import { STYLES } from './styles'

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

/** Day N's date ('YYYY-MM-DD') = the trip's first date + (N-1) days, by calendar arithmetic (no timezone). */
function dayDate(start: string, day: number): string {
  const [y, m, d] = start.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + day - 1))
  const p = (n: number) => String(n).padStart(2, '0')
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`
}

/** The date a new piece on this page shows: the day page's date, else the trip's first date, else ''. */
function exampleDate(book: Book, page: Page): string {
  if (!book.dateRange) return ''
  const iso = page.day !== undefined ? dayDate(book.dateRange[0], page.day) : book.dateRange[0]
  return shortDate(iso)
}

function exampleFields(kind: PieceKind, book: Book, page: Page): Record<string, string> {
  const date = exampleDate(book, page)
  const all: Record<string, string> = (() => {
    switch (kind) {
      case 'ticket': return { title: 'Train', place: 'Kathmandu', date, number: '042' }
      case 'boarding': return { from: 'KTM', to: 'PKR', flight: 'YT 671', seat: '12A', date, name: book.author }
      case 'postcard': return { place: book.title, message: 'Wish you were here!', to: 'Everyone at home' }
      case 'tag': return { name: book.author, from: 'Home', to: book.title }
      case 'day': return { weather: 'sunny', mood: 'happy' }
    }
  })()
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== ''))
}

/** A new piece centred on `centre`, at its default size, with example text and the style's accent. */
export function newPiece(kind: PieceKind, book: Book, page: Page, centre: { x: number; y: number }): PieceEl {
  const { w, h } = PIECE_SIZE[kind]
  return {
    id: uid(), type: 'piece', box: { x: centre.x - w / 2, y: centre.y - h / 2, w, h }, rotation: 0, kind,
    fields: exampleFields(kind, book, page), color: STYLES[book.theme].stamp[0],
  }
}
