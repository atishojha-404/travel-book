// Who prints this book: what the book keeps about it, reading that back safely, and the edits.
import type { Book, BookPrinter, CoverMeasure, Mm } from './model'
import type { Op } from './ops'
import { PRINTERS, type Printer, type PrinterKind } from './printers'

/** The printer chosen in place of a print shop: the booklet card is for it. */
export const AT_HOME = 'home'

export interface ChosenPrinter { printer: Printer; kind: PrinterKind }

/** The printer the book is made for; null for Another printer, At home, and one this app doesn't know. */
export function printerOf(book: Pick<Book, 'printer'>): ChosenPrinter | null {
  const printer = PRINTERS.find((p) => p.id === book.printer?.id)
  const kind = printer?.kinds.find((k) => k.id === book.printer?.kind)
  return printer && kind ? { printer, kind } : null
}

/** The book names a printer, or a kind of book, that is not (or no longer) in the app. */
export const unknownPrinter = (book: Pick<Book, 'printer'>): boolean => !!book.printer && book.printer.id !== AT_HOME && !printerOf(book)

/** The app's rules for the book's printer are others than when it was chosen. */
export const rulesChanged = (book: Pick<Book, 'printer'>): boolean => {
  const chosen = printerOf(book)
  return !!chosen && book.printer?.rules !== chosen.printer.rules
}

/** null: Another printer. A printer without a `kind` gets its first; the measurements are of one kind of book, so they go. */
export const setPrinter = (id: string | null, kind?: string): Op => (b) => {
  const { printer: old, ...rest } = b
  if (id === null) return old ? rest : b
  if (id === AT_HOME) return old?.id === id ? b : { ...rest, printer: { id } }
  const p = PRINTERS.find((x) => x.id === id)
  if (!p) return b
  const k = (p.kinds.find((x) => x.id === kind) ?? p.kinds[0]).id
  if (old?.id === id && old.kind === k) return old.rules === p.rules ? b : { ...b, printer: { ...old, rules: p.rules } }
  return { ...rest, printer: { id, kind: k, rules: p.rules } }
}

export const measureFor = (book: Pick<Book, 'printer'>, pages: number): CoverMeasure | undefined => book.printer?.measures?.find((m) => m.pages === pages)

/** What the printer's page says for a book of `pages` pages; an undefined value is taken away. */
export const setMeasure = (pages: number, patch: Partial<Omit<CoverMeasure, 'pages'>>): Op => (b) => {
  if (!printerOf(b)) return b
  const merged = cleanMeasure({ ...measureFor(b, pages), ...patch, pages })
  const others = (b.printer?.measures ?? []).filter((m) => m.pages !== pages)
  const measures = merged ? [...others, merged].sort((x, y) => x.pages - y.pages).slice(-MOST_MEASURES) : others
  const { measures: _old, ...printer } = b.printer!
  void _old
  return { ...b, printer: { ...printer, ...(measures.length ? { measures } : {}) } }
}

export const MEASURE_LIMITS = { spineMm: [1, 80], coverW: [100, 1400], coverH: [60, 700] } as const satisfies Record<string, readonly [Mm, Mm]>
const MOST_MEASURES = 20
const ID = /^[a-z0-9-]{1,40}$/

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const whole = (v: unknown, most: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= most

function cleanMeasure(v: unknown): CoverMeasure | undefined {
  if (!isObj(v) || !whole(v.pages, 5000)) return undefined
  const out: CoverMeasure = { pages: v.pages }
  for (const k of ['spineMm', 'coverW', 'coverH'] as const) {
    const n = v[k], [lo, hi] = MEASURE_LIMITS[k]
    if (typeof n === 'number' && n >= lo && n <= hi) out[k] = n
  }
  return Object.keys(out).length > 1 ? out : undefined
}

/** A damaged choice is dropped; one this app doesn't know is kept, to be said on screen and for the app that does. */
export function cleanPrinter(v: unknown): BookPrinter | undefined {
  if (!isObj(v) || typeof v.id !== 'string' || !ID.test(v.id)) return undefined
  if (v.id === AT_HOME) return { id: v.id }
  const seen = new Set<number>()
  const measures = (Array.isArray(v.measures) ? v.measures : []).slice(0, MOST_MEASURES).flatMap((m) => {
    const c = cleanMeasure(m)
    if (!c || seen.has(c.pages)) return []
    seen.add(c.pages)
    return [c]
  })
  return {
    id: v.id, ...(typeof v.kind === 'string' && ID.test(v.kind) ? { kind: v.kind } : {}), ...(whole(v.rules, 1e6) ? { rules: v.rules } : {}),
    ...(measures.length ? { measures } : {}),
  }
}

/** The choice as a look carries it: the measurements are of one book. */
export function lookPrinter(p: BookPrinter | undefined): BookPrinter | undefined {
  if (!p) return undefined
  const { measures: _of, ...rest } = p
  void _of
  return rest
}
/** A look's printer for a book; the same printer and kind as before keeps what was typed for this book. */
export const withLookPrinter = (own: BookPrinter | undefined, look: BookPrinter | undefined): { printer?: BookPrinter } => {
  if (!look) return own ? { printer: own } : {}
  const same = own?.id === look.id && own.kind === look.kind
  return { printer: { ...look, ...(same && own.measures ? { measures: own.measures } : {}) } }
}
