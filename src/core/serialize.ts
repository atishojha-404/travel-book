// travelbook.json: reading, writing, validating and relinking a saved book.
// The file is the Book itself ("version": 1) plus two optional top-level extras that are not part of the
// Book: `savedAt` (ISO time of the save, used to tell a newer autosave from the file) and `userStickerData`
// (sticker id -> data URL, embedded when the book is downloaded from a read-only folder).
import { ILLUSTRATIONS } from './illustrations'
import { isRealDay } from './dates'
import { kindFromPath, type MediaItem } from './media'
import type { PaperPatch } from './ops'
import type { Look } from './bookLook'
import { LANGS, SAY_KEYS, type LangId, type Said, type SayArg, type SayKey } from './lang'
import { DOODLE_MAX_NUMBERS, DOODLE_MAX_STROKES, DOODLE_PT_MARGIN } from './doodle'
import { isBackPhoto } from './backRoles'
import { BACK_LINES, BACK_PARTS, FILTER_IDS, FRAMES, HOME_PAPERS, HOME_TURNS, LOOK_KINDS, MAX_GOAL, MAX_PHOTO_LOOKS, MIN_GOAL, PATTERN_IDS, PIECE_KINDS, PLACE_MAX_CHARS, TITLE_PLACES, type BackChoice, type BackPage, type BackPart, type Book, type Box, type Choosing, type CoverChoice, type CrewMember, type Element, type LaidPage, type PageLook, type PhotoLook, type PhotoRef, type PieceKind, type StackNote, type Stroke } from './model'
import { QR_CAPTION_MM, QR_MIN_W, cleanQrCaption, cleanQrLink, qrBoxHeight } from './qrCode'
import { MOOD, PIECE_FIELDS, WEATHER } from './pieces'
import { MAX_TRIM_MM, MIN_TRIM_MM, PRINT_MARGIN_LIMITS, PRINT_SHOP_LIMITS, SIZE_PT_LIMITS } from './units'
import { repairPanoramas } from './layout/panorama'
import { cleanPrinter, lookPrinter, printerForTrim } from './printerChoice'
import { cleanFolders, isBelow, personOf } from './whose'

export class InvalidProject extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidProject'
  }
}

export interface Project {
  book: Book; savedAt: string | null; userStickerData: Record<string, string>
  /** Damaged elements that were left out ("page 3, element 2"), so the rest of the book still opens. */
  skipped: string[]
}
export interface ToJsonOptions { savedAt?: string; userStickerData?: Record<string, string> }

// ---- writing ---------------------------------------------------------------------------------------

const TOP_ORDER = [
  'version', 'savedAt', 'title', 'author', 'dateRange', 'theme', 'cover', 'backCover', 'trim', 'bleed', 'safe', 'gutterSafe', 'copyNameOnCover', 'printShop', 'homePrint', 'printer', 'pageLook', 'lang', 'langReady', 'keepHome', 'pageNumbers', 'choosing', 'folders',
  'photos', 'picks', 'crew', 'pages', 'cameraOffsetsMin', 'userStickers', 'userStickerData',
]
const FIRST = ['id', 'type', 'kind']

/** Copies a JSON value with object keys in a fixed order (id/type/kind first, then alphabetical). */
function ordered(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(ordered)
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    const keys = Object.keys(o).filter((k) => o[k] !== undefined)
      .sort((a, b) => {
        const ia = FIRST.indexOf(a), ib = FIRST.indexOf(b)
        if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
        return a < b ? -1 : a > b ? 1 : 0
      })
    return Object.fromEntries(keys.map((k) => [k, ordered(o[k])]))
  }
  return v
}

export function toJson(book: Book, opts: ToJsonOptions = {}): string {
  const all: Record<string, unknown> = { ...book }
  if (opts.savedAt) all.savedAt = opts.savedAt
  if (opts.userStickerData && Object.keys(opts.userStickerData).length) all.userStickerData = opts.userStickerData
  const top = Object.fromEntries(TOP_ORDER.filter((k) => all[k] !== undefined).map((k) => [k, ordered(all[k])]))
  return JSON.stringify(top, null, 2) + '\n'
}

/** The book's canonical text (key order fixed, no save time or sticker data): equal keys mean the same book. */
export const bookKey = (book: Book): string => toJson(book, { savedAt: '-' })
/** Whether two books are the same once written (key order does not matter). */
export const sameBook = (a: Book, b: Book): boolean => bookKey(a) === bookKey(b)

// ---- reading ---------------------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const optStr = (v: unknown): boolean => v === undefined || isStr(v)
const isBox = (v: unknown): boolean => isObj(v) && isNum(v.x) && isNum(v.y) && isNum(v.w) && isNum(v.h)

const ELEMENT_TYPES = ['photo', 'text', 'sticker', 'tape', 'stamp', 'piece', 'qr', 'doodle']
const PAGE_KINDS = ['cover', 'crew', 'dedication', 'content', 'notes', 'back']
const BACKGROUNDS = ['lined', 'dotted', 'grid', 'plain', 'kraft', 'cloth', 'watercolour', 'map', 'photo']
const COVER_DESIGNS = ['kraft', 'cloth', 'photo', 'illustrated', 'plain', 'split', 'framed', 'window', 'collage', 'pattern']
const STYLES = ['diary', 'minimal', 'vintage', 'scrapbook']
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
const FONTS = ['caveat', 'kalam', 'special-elite', 'patrick-hand', 'shadows', 'amatic', 'playfair', 'nunito']
const ALIGNS = ['left', 'center', 'right']
const TEXT_ROLES = ['title', 'dates', 'day-heading', 'crew-name', 'crew-nickname', 'dedication-name', 'dedication-note', 'dedication-signature', 'body', 'back-blurb', 'back-line', 'day-line', 'chapter-title', 'chapter-dates', 'friends-heading', 'friend-note', 'prompt', 'prompt-answer']
const DOODLE_ROLES = ['back-barcode', 'day-map', 'chapter-map']
const PHOTO_ROLES = ['crew-face', 'cover-hero', 'cover-extra', 'back-photo', 'back-hero']
const inList = (list: readonly string[], v: unknown): boolean => isStr(v) && list.includes(v)
const optIn = (list: readonly string[], v: unknown): boolean => v === undefined || inList(list, v)

/**
 * Size limits: a project file is untrusted input. stringChars is also the editor's limit for one text
 * (a long diary page is ~10k characters, so this leaves a wide margin).
 */
export const LIMITS = { pages: 2000, elementsPerPage: 500, photos: 50_000, crew: 200, stringChars: 200_000, stickerDataChars: 50_000_000, photoLooks: MAX_PHOTO_LOOKS }
/** Element boxes (mm, trim coordinates) are kept within this distance of the page. */
const BOX_LIMIT_MM = 1000

/** Sticker files live at stickers/<id>.<png|svg>; ids are file-name safe. */
export const STICKER_PATH = /^stickers\/[A-Za-z0-9_-]+\.(png|svg)$/
export const SAFE_ID = /^[A-Za-z0-9_-]+$/
export const STICKER_DATA_URL = /^data:image\/(png|svg\+xml);base64,[A-Za-z0-9+/]*={0,2}$/

function fail(what: string): never {
  throw new InvalidProject(`This file is not a usable Travel Book project: ${what}.`)
}

/** Fails on any string longer than the limit anywhere in the value. Iterative: no stack overflow on deep input. */
function checkStrings(root: unknown): void {
  const stack: unknown[] = [root]
  while (stack.length) {
    const v = stack.pop()
    if (isStr(v)) { if (v.length > LIMITS.stringChars) fail('it contains a text that is far too long') }
    else if (Array.isArray(v)) stack.push(...v)
    else if (isObj(v)) stack.push(...Object.values(v))
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const clampBox = (b: Box, lo: number, hi: number, wHi = hi): Box =>
  ({ x: clamp(b.x, lo, hi), y: clamp(b.y, lo, hi), w: clamp(b.w, 0, wHi), h: clamp(b.h, 0, wHi) })
/** A photo crop kept inside the image and never empty (a zero-size crop would divide by zero when drawn). */
const MIN_CROP = 1e-3
function cropBox(c: Box): Box {
  const w = clamp(c.w, MIN_CROP, 1), h = clamp(c.h, MIN_CROP, 1)
  return { x: clamp(c.x, 0, 1 - w), y: clamp(c.y, 0, 1 - h), w, h }
}
const clampMargin = (k: keyof typeof PRINT_MARGIN_LIMITS, v: number): number => clamp(v, PRINT_MARGIN_LIMITS[k][0], PRINT_MARGIN_LIMITS[k][1])
const clip = (v: string) => (v.length > LIMITS.stringChars ? v.slice(0, LIMITS.stringChars) : v)

/** The piece's known string fields only, clipped; a weather or mood that is not in its list is dropped. */
function readPieceFields(kind: string, fields: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const { key } of PIECE_FIELDS[kind as PieceKind]) {
    const v = fields[key]
    if (!isStr(v)) continue
    if (key === 'weather' && !WEATHER.some((w) => w.id === v)) continue
    if (key === 'mood' && !MOOD.some((m) => m.id === v)) continue
    out[key] = clip(v)
  }
  return out
}

/**
 * What each key's arguments are, position by position: 'n' a number, 's' a string, a list one of those strings;
 * a trailing '?' allows null (and leaving it off the end). A record that does not fit its key is dropped.
 */
type ArgKind = 'n' | 'n?' | 's' | 's?' | 'y?' | 'y' | readonly string[]
const SPECIALS = ['stats', 'packing', 'moments', 'awards', 'map'], STATS = ['days', 'photos', 'places', 'km', 'crew']
const SAY_ARGS: Record<SayKey, readonly ArgKind[]> = {
  day: ['n'], dayPlace: ['n', 's'], dayLine: ['s', 'n?'], caption: ['n', 's'], captionSun: ['n', ['sunrise', 'sunset']],
  range: ['s', 's'], chapterDates: ['s', 's', 'n'], crewTitle: [], crewStamp: ['y?'], dedicationLabel: [], dedicationCrew: [],
  specialTitle: [SPECIALS], statLabel: [STATS], statsStamp: [], packing: [], award: ['n'], momentCaption: ['n', 's'],
  routeLine: ['n'], north: [], friendsHeading: ['n?'], friendNoteUndated: ['s', 's', 's'], blurb: ['n', 's?', 's?', 'n', 's?'],
  facts: ['n', 'n', 'n', 'n'], until: [], madeWith: [], newText: [], newStamp: ['y'], qrCaption: [],
  pieceSample: [['train', 'wish', 'everyone', 'home']], pieceDate: ['s'], distance: ['n'],
}
const optional = (k: ArgKind): boolean => typeof k === 'string' && k.endsWith('?')
function fits(k: ArgKind, v: unknown): boolean {
  if (typeof k !== 'string') return inList(k, v)
  if (v === null) return k.endsWith('?')
  if (k[0] === 'n') return isNum(v)
  if (k[0] === 's') return isStr(v)
  return isNum(v) || isStr(v) // a year: as the app has it, digits or a number
}

/** A recorded `Said` that fits its key (known key, arguments of the right count and kinds), or undefined. */
export function cleanSaid(v: unknown): Said | undefined {
  if (!isObj(v) || !inList(SAY_KEYS, v.key)) return undefined
  const kinds = SAY_ARGS[v.key as SayKey]
  if (v.args !== undefined && !Array.isArray(v.args)) return undefined
  const args = (v.args ?? []) as unknown[]
  let need = kinds.length // optional positions at the end may be left off
  while (need > 0 && optional(kinds[need - 1])) need--
  if (args.length < need || args.length > kinds.length) return undefined
  if (!args.every((a, i) => fits(kinds[i], a) && (!isStr(a) || a.length <= LIMITS.stringChars))) return undefined
  return v.args === undefined ? { key: v.key as SayKey } : { key: v.key as SayKey, args: [...args] as SayArg[] }
}

/** A piece's records, for its own known fields only; undefined when none is usable. */
function cleanFieldsSaid(kind: string, v: unknown): Record<string, Said> | undefined {
  if (!isObj(v)) return undefined
  const out: Record<string, Said> = {}
  for (const { key } of PIECE_FIELDS[kind as PieceKind]) {
    // Weather and mood are kept as keys and named in the book's language when drawn: they record nothing.
    if (key === 'weather' || key === 'mood') continue
    const s = cleanSaid(v[key]); if (s) out[key] = s
  }
  return Object.keys(out).length ? out : undefined
}

/** `key` set to `value`, or removed when there is none. */
function setOrDrop(o: Record<string, unknown>, key: string, value: unknown): void {
  if (value === undefined) delete o[key]
  else o[key] = value
}

/** A doodle's usable strokes (bad ones dropped, at most DOODLE_MAX_STROKES), each with at most DOODLE_MAX_NUMBERS clamped numbers. */
function readStrokes(v: unknown): Stroke[] {
  if (!Array.isArray(v)) return []
  const out: Stroke[] = []
  for (const s of v) {
    if (out.length >= DOODLE_MAX_STROKES) break
    if (!isObj(s) || !isStr(s.color) || !HEX_COLOR.test(s.color) || !isNum(s.width) || s.width <= 0 || s.width > 1) continue
    if (!Array.isArray(s.pts) || !s.pts.length || s.pts.length % 2 || !s.pts.every(isNum)) continue
    out.push({ color: s.color, width: s.width, pts: s.pts.slice(0, DOODLE_MAX_NUMBERS).map((n: number) => clamp(n, -DOODLE_PT_MARGIN, 1 + DOODLE_PT_MARGIN)) })
  }
  return out
}

/** A photo's panorama link: absent, or an id and a half. */
const validPanorama = (v: unknown): boolean => v === undefined || (isObj(v) && isStr(v.id) && inList(['left', 'right'], v.half))

/** A usable element (geometry clamped, over-long text clipped), or null when it is damaged. */
function readElement(e: unknown): Record<string, unknown> | null {
  if (!isObj(e) || !isStr(e.id) || !inList(ELEMENT_TYPES, e.type) || !isBox(e.box) || !isNum(e.rotation)) return null
  let strokes: Stroke[] = []
  switch (e.type) {
    case 'photo':
      if (!isStr(e.photoId) || !isBox(e.crop) || !optStr(e.caption) || !optIn(PHOTO_ROLES, e.role) || !validPanorama(e.panorama)) return null
      break
    case 'text':
      if (!isStr(e.text) || !inList(FONTS, e.font) || !isNum(e.sizePt) || !isStr(e.color) || !inList(ALIGNS, e.align) || !optIn(TEXT_ROLES, e.role)) return null
      break
    case 'sticker': if (!isStr(e.stickerId)) return null; break
    case 'tape': if (!isStr(e.color)) return null; break
    case 'stamp': if (!Array.isArray(e.lines) || !e.lines.every(isStr) || !isStr(e.color)) return null; break
    case 'piece': if (!inList(PIECE_KINDS, e.kind) || !isObj(e.fields) || !isStr(e.color) || !HEX_COLOR.test(e.color)) return null; break
    case 'qr': if (!isStr(e.url) || cleanQrLink(e.url) === null) return null; break
    case 'doodle': strokes = readStrokes(e.strokes); if (!strokes.length) return null; break
  }
  const out: Record<string, unknown> = { ...e, box: clampBox(e.box as Box, -BOX_LIMIT_MM, BOX_LIMIT_MM), rotation: clamp(e.rotation as number, -360, 360) }
  if (e.type === 'doodle') { out.strokes = strokes; if (!inList(DOODLE_ROLES, e.role)) delete out.role }
  if (e.type === 'photo') {
    out.crop = cropBox(e.crop as Box)
    if (!inList(FRAMES, e.frame)) out.frame = 'none'
    if (!inList(FILTER_IDS, e.filter)) delete out.filter
    if (e.brighten !== true) delete out.brighten
    if (!isStr(e.tapeId)) delete out.tapeId
  }
  if (e.type === 'photo' && isStr(e.caption)) out.caption = clip(e.caption)
  if (e.type === 'text' && !isStr(e.noteBy)) delete out.noteBy
  if (e.type === 'text' && !isStr(e.block)) delete out.block
  if (e.type === 'text' && !(inList(BACK_PARTS, e.part) && inList(['back-blurb', 'back-line'], e.role))) delete out.part
  if (e.type === 'text') {
    if (e.bold !== true) delete out.bold
    if (e.italic !== true) delete out.italic
    if (e.justify !== true || e.align !== 'left') delete out.justify
  }
  if (e.type === 'text') { out.text = clip(e.text as string); out.sizePt = clamp(e.sizePt as number, SIZE_PT_LIMITS[0], SIZE_PT_LIMITS[1]) }
  if (e.type === 'qr') {
    out.url = cleanQrLink(e.url as string)
    const caption = isStr(e.caption) ? cleanQrCaption(e.caption) : undefined
    if (caption) out.caption = caption; else delete out.caption
    const b = out.box as Box
    const w = Math.min(Math.max(QR_MIN_W, b.w), BOX_LIMIT_MM - (caption ? QR_CAPTION_MM : 0)) // the height stays in range too
    out.box = { ...b, w, h: qrBoxHeight(w, caption) }
  }
  if (e.type === 'piece') out.fields = readPieceFields(e.kind as string, e.fields as Record<string, unknown>)
  // A damaged record is dropped; the value it was about stays as written.
  if (e.type === 'text' || e.type === 'stamp') setOrDrop(out, 'said', cleanSaid(e.said))
  if (e.type === 'photo' || e.type === 'qr') setOrDrop(out, 'captionSaid', cleanSaid(e.captionSaid))
  if (e.type === 'piece') setOrDrop(out, 'fieldsSaid', cleanFieldsSaid(e.kind as string, e.fieldsSaid))
  const { text: _t, caption: _c, ...rest } = out
  void _t; void _c
  try { checkStrings(rest) } catch { return null } // an over-long id, colour or stamp line: not something the app writes
  return out
}

function validate(o: Record<string, unknown>): void {
  const need = (ok: boolean, field: string) => { if (!ok) fail(`"${field}" is missing or wrong`) }
  need(isStr(o.title), 'title')
  need(isStr(o.author), 'author')
  need(o.dateRange === null || (Array.isArray(o.dateRange) && o.dateRange.length === 2 && o.dateRange.every(isStr)), 'dateRange')
  need(inList(STYLES, o.theme), 'theme')
  need(o.cover === undefined || (isObj(o.cover) && inList(COVER_DESIGNS, o.cover.design)), 'cover')
  need(isObj(o.trim) && isNum(o.trim.w) && isNum(o.trim.h) && isStr(o.trim.preset), 'trim')
  need(isNum(o.bleed), 'bleed')
  need(isNum(o.safe), 'safe')
  need(isNum(o.gutterSafe), 'gutterSafe')
  need(o.copyNameOnCover === undefined || typeof o.copyNameOnCover === 'boolean', 'copyNameOnCover')
  need(Array.isArray(o.photos) && o.photos.length <= LIMITS.photos && o.photos.every((p) => isObj(p) && isStr(p.id) && isStr(p.relPath) && isNum(p.size) && (p.takenAt === null || isStr(p.takenAt))), 'photos')
  need(Array.isArray(o.picks) && o.picks.every(isStr), 'picks')
  need(Array.isArray(o.crew) && o.crew.length <= LIMITS.crew && o.crew.every((c) => isObj(c) && isStr(c.id) && isStr(c.name)
    && optStr(c.nickname) && optStr(c.note) && optStr(c.facePhotoId) && optStr(c.coverPhotoId) && (c.faceCrop === undefined || isBox(c.faceCrop))), 'crew')
  need(Array.isArray(o.pages) && o.pages.length <= LIMITS.pages, 'pages')
  need(isObj(o.cameraOffsetsMin) && Object.values(o.cameraOffsetsMin).every(isNum), 'cameraOffsetsMin')
  need(Array.isArray(o.userStickers) && o.userStickers.every((s) => isObj(s) && isStr(s.id) && isStr(s.relPath)), 'userStickers')
  ;(o.pages as unknown[]).forEach((p, i) => {
    if (!isObj(p) || !isStr(p.id) || !inList(PAGE_KINDS, p.kind) || !inList(BACKGROUNDS, p.background) || !Array.isArray(p.elements) || !(p.day === undefined || isNum(p.day))
      || !(p.paperColor === undefined || (isStr(p.paperColor) && HEX_COLOR.test(p.paperColor))) || !optStr(p.bgPhotoId)
      || !(p.bgFade === undefined || (isNum(p.bgFade) && p.bgFade >= 0 && p.bgFade <= 1)) || !optIn(ILLUSTRATIONS, p.illustration)) {
      fail(`page ${i + 1} is damaged`)
    }
    if (p.elements.length > LIMITS.elementsPerPage) fail(`page ${i + 1} has too many elements`)
  })
}

/** Pages with their damaged elements left out (listed in `skipped`) and the rest clamped. */
function readPages(pages: Record<string, unknown>[], skipped: string[], photoIds: Set<string>): unknown[] {
  return pages.map((p, i) => ({
    ...Object.fromEntries(Object.entries(p).filter(([k, v]) => (k !== 'bgPhotoId' || (isStr(v) && photoIds.has(v))) && (k !== 'filler' || v === true) && (k !== 'pattern' || inList(PATTERN_IDS, v)))), // an unknown background photo or pattern and any filler but true are dropped
    elements: (p.elements as unknown[]).flatMap((e, j) => {
      const el = readElement(e)
      if (!el) skipped.push(`page ${i + 1}, element ${j + 1}`)
      return el ? [el] : []
    }),
  }))
}

/** Embedded sticker images: PNG/SVG data URLs only, bounded in total. A bad entry is skipped (the sticker shows as missing). */
function readStickerData(v: unknown): Record<string, string> {
  if (v === undefined) return {}
  if (!isObj(v)) fail('"userStickerData" is wrong')
  const out: Record<string, string> = {}
  let total = 0
  for (const [id, d] of Object.entries(v)) {
    if (!isStr(d) || !STICKER_DATA_URL.test(d)) continue
    total += d.length
    if (total > LIMITS.stickerDataChars) fail('"userStickerData" is too large')
    out[id] = d
  }
  return out
}

/** Sticker paths are only ever stickers/<id>.png|svg; anything else is replaced by one derived from the id. */
function cleanStickers(list: { id: string; relPath: string }[], data: Record<string, string>): { id: string; relPath: string }[] {
  return list.filter((s) => SAFE_ID.test(s.id)).map((s) => {
    if (STICKER_PATH.test(s.relPath)) return { id: s.id, relPath: s.relPath }
    return { id: s.id, relPath: `stickers/${s.id}.${data[s.id]?.startsWith('data:image/svg') ? 'svg' : 'png'}` }
  })
}

/** A damaged printShop is dropped (never rejects the file); an out-of-range number is dropped, the rest is kept. */
function cleanPrintShop(v: unknown): Book['printShop'] {
  if (!isObj(v) || (v.binding !== 'softcover' && v.binding !== 'hardcover')) return undefined
  const out: NonNullable<Book['printShop']> = { binding: v.binding }
  for (const k of ['spineMm', 'wrapMm', 'maxPages'] as const) {
    // A page count is whole; a hand-edited 150.6 is read as 151.
    const n = k === 'maxPages' && isNum(v[k]) ? Math.round(v[k]) : v[k], [lo, hi] = PRINT_SHOP_LIMITS[k]
    if (isNum(n) && n >= lo && n <= hi) out[k] = n
  }
  return out
}

/** Each part that is not one of the known values is dropped; nothing left, nothing kept. */
function cleanHomePrint(v: unknown): Book['homePrint'] {
  if (!isObj(v)) return undefined
  const paper = HOME_PAPERS.find((p) => p === v.paper), turn = HOME_TURNS.find((t) => t === v.turn)
  const out = { ...(paper ? { paper } : {}), ...(turn ? { turn } : {}), ...(v.stackAsItLies === true ? { stackAsItLies: true as const } : {}) }
  return Object.keys(out).length ? out : undefined
}

/**
 * A paper a look carries: a known background, a #rrggbb colour and a 0..1 fade, or nothing when any is wrong (a
 * paper without its colour would be another paper). Never a background photo: that belongs to its trip.
 */
function cleanLookPaper(v: unknown): PaperPatch | undefined {
  if (!isObj(v) || !inList(BACKGROUNDS, v.background) || v.background === 'photo') return undefined
  if (!(v.paperColor === undefined || (isStr(v.paperColor) && HEX_COLOR.test(v.paperColor)))) return undefined
  if (!(v.bgFade === undefined || (isNum(v.bgFade) && v.bgFade >= 0 && v.bgFade <= 1))) return undefined
  const out: PaperPatch = { background: v.background as PaperPatch['background'] }
  if (v.paperColor !== undefined) out.paperColor = v.paperColor as string
  if (v.bgFade !== undefined) out.bgFade = v.bgFade as number
  return out
}

/** The most photos one cover shows (a collage of four). */
const MAX_COVER_PHOTOS = 4

const hexColor = (v: unknown): string | undefined => (isStr(v) && HEX_COLOR.test(v) ? v : undefined)

/** How a cover photo looked, its crop kept inside the photo; undefined without a usable crop. */
function cleanPhotoLook(v: unknown): PhotoLook | undefined {
  if (!isObj(v) || !isBox(v.crop)) return undefined
  const captionSaid = cleanSaid(v.captionSaid)
  return {
    crop: cropBox(v.crop as Box),
    ...(inList(FILTER_IDS, v.filter) ? { filter: v.filter as PhotoLook['filter'] } : {}),
    ...(v.brighten === true ? { brighten: true } : {}),
    ...(isStr(v.caption) && v.caption ? { caption: clip(v.caption), ...(captionSaid ? { captionSaid } : {}) } : {}),
  }
}

/** The photo settings of the book's own photos, the latest LIMITS.photoLooks of them; undefined when none is usable. */
function cleanPhotoLooks(v: unknown, photoIds: Set<string>): Record<string, PhotoLook> | undefined {
  if (!isObj(v)) return undefined
  const out: [string, PhotoLook][] = []
  for (const [id, raw] of Object.entries(v).reverse()) {
    if (out.length >= LIMITS.photoLooks) break
    const look = photoIds.has(id) ? cleanPhotoLook(raw) : undefined
    if (look) out.push([id, look])
  }
  return out.length ? Object.fromEntries(out.reverse()) : undefined
}

/** The page something was laid out for, kept within what the app accepts, or undefined when it is not one. */
const cleanLaidPage = (v: unknown): LaidPage | undefined =>
  (isObj(v) && isNum(v.w) && isNum(v.h) && isNum(v.bleed) && v.w > 0 && v.h > 0 && v.bleed >= 0
    ? { w: clamp(v.w, MIN_TRIM_MM, MAX_TRIM_MM), h: clamp(v.h, MIN_TRIM_MM, MAX_TRIM_MM), bleed: clampMargin('bleed', v.bleed) } : undefined)
function cleanBackPage(v: unknown): BackPage | undefined {
  const page = cleanLaidPage(v)
  return page && isObj(v) && isNum(v.safe) && isNum(v.gutterSafe) && v.safe >= 0 && v.gutterSafe >= 0 
    ? { ...page, safe: clampMargin('safe', v.safe), gutterSafe: clampMargin('gutterSafe', v.gutterSafe) } : undefined
}

function cleanPartsOn(v: unknown): BackChoice['partsOn'] {
  const out = isObj(v) ? ([...BACK_PARTS, 'year'] as const).flatMap((p) => { const page = cleanBackPage(v[p]); return page ? [[p, page]] : [] }) : []
  return out.length ? Object.fromEntries(out) : undefined
}

/** The fields the front and the back cover share, each kept only when it is usable. */
function cleanCoverFields(v: Record<string, unknown>, photoIds: Set<string>): Omit<BackChoice, 'off'> {
  const out: Record<string, unknown> = {}
  if (inList(COVER_DESIGNS, v.design)) out.design = v.design
  if (inList(ILLUSTRATIONS, v.illustration)) out.illustration = v.illustration
  setOrDrop(out, 'clothColor', hexColor(v.clothColor))
  setOrDrop(out, 'color', hexColor(v.color))
  if (inList(PATTERN_IDS, v.pattern)) out.pattern = v.pattern
  const ids = Array.isArray(v.photoIds) ? [...new Set(v.photoIds)].filter((id) => isStr(id) && photoIds.has(id)).slice(0, MAX_COVER_PHOTOS) : []
  if (ids.length) out.photoIds = ids
  // Each id belongs to its own slot, so with a bad one none can be trusted; the picks above still are.
  const placed = Array.isArray(v.placedIds) ? v.placedIds.slice(0, MAX_COVER_PHOTOS) : []
  if (placed.length && placed.every((id) => isStr(id) && photoIds.has(id))) out.placedIds = placed
  const on = cleanLaidPage(v.placedOn), count = isObj(v.placedOn) ? v.placedOn.count : undefined
  setOrDrop(out, 'placedOn', on && (count === 2 || count === 3 || count === 4) ? { ...on, count } : on)
  if (v.photoCount === 2 || v.photoCount === 3 || v.photoCount === 4) out.photoCount = v.photoCount
  if (isStr(v.keptPhotoId) && photoIds.has(v.keptPhotoId)) out.keptPhotoId = v.keptPhotoId
  setOrDrop(out, 'photoLooks', cleanPhotoLooks(v.photoLooks, photoIds))
  return out
}

/** What lay between the cover's photos; undefined when nothing usable is said. */
function cleanBetween(v: unknown): StackNote[] | undefined {
  const out = Array.isArray(v) ? v.slice(0, LIMITS.elementsPerPage).flatMap((n) => (isObj(n) && isStr(n.id) && isNum(n.on) && n.on >= 0 ? [{ id: n.id, on: Math.min(Math.round(n.on), MAX_COVER_PHOTOS) }] : [])) : []
  return out.length ? out : undefined
}

/** The front cover's choice; validate() has already refused an unknown design. */
function cleanCover(v: CoverChoice, photoIds: Set<string>): CoverChoice {
  const raw: unknown = v.fitted
  const fitted = isObj(raw) ? (['title', 'dates'] as const).flatMap((role) => { const pt = raw[role]; return isNum(pt) && pt > 0 ? [[role, clamp(pt, SIZE_PT_LIMITS[0], SIZE_PT_LIMITS[1])]] : [] }) : []
  const wordsOn = cleanBackPage(v.wordsOn), between = cleanBetween(v.between)
  return {
    ...cleanCoverFields({ ...v }, photoIds), design: v.design,
    ...(inList(TITLE_PLACES, v.titleAt) ? { titleAt: v.titleAt } : {}),
    ...(fitted.length ? { fitted: Object.fromEntries(fitted) } : {}),
    ...(wordsOn ? { wordsOn } : {}),
    ...(v.stickersOff === true ? { stickersOff: true } : {}),
    ...(between ? { between } : {}),
  }
}

/** A strip of small photos that was put away: only the back's photos, of the book's own, and their tapes; undefined when none is left. */
function cleanStrip(v: unknown, photoIds: Set<string>): Element[] | undefined {
  if (!Array.isArray(v)) return undefined
  const els = v.slice(0, LIMITS.elementsPerPage).flatMap((e) => (readElement(e) ?? []) as Element[] | Element)
  const photos = new Set(els.filter((e) => isBackPhoto(e) && photoIds.has(e.photoId)).map((e) => e.id))
  const tapes = new Set([...photos].map((id) => `${id}.tape`))
  return photos.size ? els.filter((e) => (e.type === 'photo' ? photos.has(e.id) && isBackPhoto(e) : e.type === 'tape' && tapes.has(e.id))) : undefined
}

/** The places noted for the back's lines, each kept only when it is usable. */
function cleanLaid(v: unknown): BackChoice['laid'] {
  if (!isObj(v)) return undefined
  const out: NonNullable<BackChoice['laid']> = {}
  for (const k of BACK_LINES) {
    const at = v[k]
    if (isObj(at) && isBox(at.box) && isNum(at.pt) && at.pt > 0) out[k] = { box: clampBox(at.box as Box, -BOX_LIMIT_MM, BOX_LIMIT_MM), pt: Math.min(at.pt, SIZE_PT_LIMITS[1]) }
  }
  return Object.keys(out).length ? out : undefined
}

/** The back cover's choice, or undefined when it is damaged. One with an unknown design follows the front again. */
function cleanBackCover(v: unknown, photoIds: Set<string>): BackChoice | undefined {
  if (!isObj(v)) return undefined
  const parts = (list: unknown) => (Array.isArray(list) ? [...new Set(list.filter((p): p is BackPart => inList(BACK_PARTS, p)))] : [])
  const off = parts(v.off), taken = parts(v.taken), keptStrip = cleanStrip(v.keptStrip, photoIds), laid = cleanLaid(v.laid)
  const keptOn = keptStrip && cleanBackPage(v.keptOn), laidOn = cleanBackPage(v.laidOn), partsOn = cleanPartsOn(v.partsOn)
  return {
    ...cleanCoverFields(v, photoIds), ...(off.length ? { off } : {}),
    ...(v.strip === true ? { strip: true } : {}), ...(taken.length ? { taken } : {}),
    ...(keptStrip ? { keptStrip } : {}), ...(keptOn ? { keptOn } : {}), ...(laid ? { laid } : {}), ...(laidOn ? { laidOn } : {}), ...(partsOn ? { partsOn } : {}),
  }
}

/** A book language as stored: one of the languages other than English, or undefined (English). */
const bookLang = (v: unknown): Exclude<LangId, 'en'> | undefined =>
  inList(LANGS, v) && v !== 'en' ? (v as Exclude<LangId, 'en'>) : undefined

/** How a cover looks, as a look carries it, each field only when it is usable; its photos and where things were are not. */
function cleanLookCover(v: Record<string, unknown>): Omit<NonNullable<Look['back']>, 'off' | 'strip'> {
  const { design, illustration, clothColor, color, pattern, photoCount } = cleanCoverFields(v, new Set())
  return {
    ...(design ? { design } : {}), ...(illustration ? { illustration } : {}), ...(clothColor ? { clothColor } : {}),
    ...(color ? { color } : {}), ...(pattern ? { pattern } : {}), ...(photoCount ? { photoCount } : {}),
  }
}

/** A saved look read back from the browser's store: the same checks and limits as a book, or null when it is damaged. */
export function cleanLook(v: unknown): Look | null {
  if (!isObj(v) || !inList(STYLES, v.theme) || !isObj(v.cover) || !inList(COVER_DESIGNS, v.cover.design)) return null
  if (!(v.cover.clothColor === undefined || (isStr(v.cover.clothColor) && HEX_COLOR.test(v.cover.clothColor)))) return null
  const t = v.trim
  if (!isObj(t) || !isNum(t.w) || !isNum(t.h) || !isStr(t.preset)) return null
  if (!isNum(v.bleed) || !isNum(v.safe) || !isNum(v.gutterSafe) || !isObj(v.papers)) return null
  if (!optIn(FRAMES, v.frame) || !(v.filter === undefined || v.filter === null || inList(FILTER_IDS, v.filter))) return null
  if (!(v.copyNameOnCover === undefined || typeof v.copyNameOnCover === 'boolean')) return null
  const papers: Look['papers'] = {}
  for (const k of LOOK_KINDS) { const p = cleanLookPaper(v.papers[k]); if (p) papers[k] = p }
  const printShop = v.printShop === undefined ? undefined : cleanPrintShop(v.printShop)
  const homePrint = cleanHomePrint(v.homePrint), printer = lookPrinter(cleanPrinter(v.printer))
  // A look never carries the spine width: it is measured for one book's page count.
  if (printShop) delete printShop.spineMm
  // An unknown illustration is dropped alone; an illustrated cover without one shows the first.
  const cover: Look['cover'] = {
    ...cleanLookCover(v.cover), design: v.cover.design as Look['cover']['design'],
    ...(inList(TITLE_PLACES, v.cover.titleAt) ? { titleAt: v.cover.titleAt as Look['cover']['titleAt'] } : {}),
  }
  // A back that can't be read says nothing, as in a look saved before backs had designs.
  const isBack = isObj(v.back) && !Array.isArray(v.back) && (v.back.design === undefined || inList(COVER_DESIGNS, v.back.design))
  const { off, strip } = (isBack && cleanBackCover(v.back, new Set())) || {}
  return {
    theme: v.theme as Look['theme'], cover,
    ...(isBack ? { back: { ...cleanLookCover(v.back as Record<string, unknown>), ...(off ? { off } : {}), ...(strip ? { strip } : {}) } } : {}),
    trim: { w: clamp(t.w, MIN_TRIM_MM, MAX_TRIM_MM), h: clamp(t.h, MIN_TRIM_MM, MAX_TRIM_MM), preset: t.preset.length <= 40 ? t.preset : 'custom' },
    bleed: clampMargin('bleed', v.bleed), safe: clampMargin('safe', v.safe), gutterSafe: clampMargin('gutterSafe', v.gutterSafe),
    papers,
    ...(v.frame !== undefined ? { frame: v.frame as Look['frame'] } : {}),
    ...(v.filter !== undefined ? { filter: v.filter as Look['filter'] } : {}),
    ...(printShop ? { printShop } : {}),
    ...(homePrint ? { homePrint } : {}),
    ...(printer ? { printer } : {}),
    ...(v.copyNameOnCover !== undefined ? { copyNameOnCover: v.copyNameOnCover as boolean } : {}),
    // A look keeps its language, English included; an unknown one is dropped, so applying keeps the book's.
    ...(inList(LANGS, v.lang) ? { lang: v.lang as LangId } : {}),
  }
}

/** A damaged pageLook is dropped (never rejects the file); unknown kinds, papers, frames and filters are left out. */
function cleanPageLook(v: unknown): PageLook | undefined {
  if (!isObj(v)) return undefined
  const out: PageLook = {}
  if (isObj(v.papers)) {
    const papers: NonNullable<PageLook['papers']> = {}
    for (const k of LOOK_KINDS) { const p = cleanLookPaper(v.papers[k]); if (p) papers[k] = p }
    out.papers = papers
  }
  if (inList(FRAMES, v.frame)) out.frame = v.frame as PageLook['frame']
  if (v.filter === null || inList(FILTER_IDS, v.filter)) out.filter = v.filter as PageLook['filter']
  return out
}

const isGoal = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= MIN_GOAL && v <= MAX_GOAL
function cleanChoosing(v: unknown): Choosing | undefined {
  if (!isObj(v) || !isGoal(v.goal)) return undefined
  return { goal: v.goal, ...(isGoal(v.passed) ? { passed: v.passed } : {}) }
}

export function parseProject(text: string): Project {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new InvalidProject('This file is not valid JSON, so it cannot be opened as a Travel Book project.') }
  if (!isObj(raw)) fail('not a Travel Book file')
  const v = raw.version
  if (isNum(v) && v > 1) {
    throw new InvalidProject(`This project was saved by a newer version of Travel Book (project version ${v}); this version only understands version 1. Update the app to open it.`)
  }
  if (v !== 1) fail('"version" is missing or not 1')
  const { userStickerData } = raw
  const { userStickerData: _omit, pages: _pages, cover: _cover, backCover: _back, folders: _folders, ...rest } = raw
  void _omit; void _pages; void _cover; void _back; void _folders
  checkStrings(rest) // pages: per element, in readPages; the covers and folders: field by field, below
  validate(raw)
  const data = readStickerData(userStickerData)
  const printShop = cleanPrintShop(raw.printShop)
  const skipped: string[] = []
  const book = Object.fromEntries(TOP_ORDER.filter((k) => k !== 'savedAt' && k !== 'userStickerData' && k in raw).map((k) => [k, raw[k]])) as unknown as Book
  if (printShop) book.printShop = printShop
  else delete book.printShop
  const homePrint = cleanHomePrint(raw.homePrint)
  if (homePrint) book.homePrint = homePrint
  else delete book.homePrint
  const printer = cleanPrinter(raw.printer)
  if (printer) book.printer = printerForTrim(printer, book.trim)
  else delete book.printer
  const pageLook = cleanPageLook(raw.pageLook)
  if (pageLook) book.pageLook = pageLook
  else delete book.pageLook
  // An unknown language loads as English; langReady, keepHome and pageNumbers are only ever true.
  const lang = bookLang(raw.lang)
  if (lang) book.lang = lang
  else delete book.lang
  if (raw.langReady !== true) delete book.langReady
  if (raw.keepHome !== true) delete book.keepHome
  if (raw.pageNumbers !== true) delete book.pageNumbers
  const choosing = cleanChoosing(raw.choosing)
  if (choosing) book.choosing = choosing
  else delete book.choosing
  const folders = cleanFolders(raw.folders)
  if (folders) book.folders = folders
  else delete book.folders
  for (const p of raw.pages as Record<string, unknown>[]) {
    if (isStr(p.id) && p.id.length > LIMITS.stringChars) fail('it contains a text that is far too long')
  }
  // A bad place name is dropped (it is only a lookup result, found again on the next open), the photo still loads.
  // So is a day set by hand that is no day, and a mark that isn't one.
  book.photos = book.photos.map((ph) => (ph.place === undefined || validPlace(ph.place) ? ph : without(ph, 'place')))
    .map((ph) => (ph.setDay === undefined || validSetDay(ph.setDay) ? ph : without(ph, 'setDay')))
    .map((ph) => (ph.decided === undefined || ph.decided === true ? ph : without(ph, 'decided')))
    .map((ph) => (ph.unsure === undefined || ph.unsure === true ? ph : without(ph, 'unsure')))
  const knownPhotos = new Set(book.photos.map((ph) => ph.id))
  // A damaged cover field is dropped alone; the cover keeps its design.
  if (book.cover) book.cover = cleanCover(book.cover, knownPhotos)
  const backCover = cleanBackCover(raw.backCover, knownPhotos)
  if (backCover) book.backCover = backCover
  else delete book.backCover
  // A cover photo that is not in the book is dropped, the person still loads.
  book.crew = book.crew.map((c) => (c.coverPhotoId !== undefined && !knownPhotos.has(c.coverPhotoId) ? Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'coverPhotoId')) as unknown as CrewMember : c))
  book.pages = readPages(raw.pages as Record<string, unknown>[], skipped, knownPhotos) as Book['pages']
  // Geometry within what the editor allows (a crafted trim of 1e9 mm would hang the export).
  const t = book.trim
  book.trim = { w: clamp(t.w, MIN_TRIM_MM, MAX_TRIM_MM), h: clamp(t.h, MIN_TRIM_MM, MAX_TRIM_MM), preset: t.preset }
  for (const k of ['bleed', 'safe', 'gutterSafe'] as const) book[k] = clampMargin(k, book[k])
  book.userStickers = cleanStickers(book.userStickers, data)
  const repaired = repairPanoramas(book)
  return { book: repaired, savedAt: isStr(raw.savedAt) ? raw.savedAt : null, userStickerData: data, skipped }
}

const validPlace = (v: unknown): boolean => isStr(v) && v.length > 0 && v.length <= PLACE_MAX_CHARS
/** Any day a photo could have been taken on. Not bound to today: a wrong clock must not lose what was set. */
const validSetDay = (v: unknown): boolean => v === null || (isStr(v) && isRealDay(v) && v >= MIN_SET_DAY && v < '2100')
export const MIN_SET_DAY = '1900-01-01'
function without(ph: PhotoRef, key: 'place' | 'setDay' | 'decided' | 'unsure'): PhotoRef {
  const out = { ...ph }
  delete out[key]
  return out
}
/** A photo as the folder has it now, on the day the owner set and with what they decided. Its place is found again. */
const refOf = (id: string, it: MediaItem, old?: PhotoRef): PhotoRef =>
  ({ id, relPath: it.relPath, size: it.size, takenAt: it.takenAt, ...(old?.setDay !== undefined ? { setDay: old.setDay } : {}), ...(old?.decided ? { decided: true } : {}), ...(old?.unsure ? { unsure: true } : {}) })

export const fromJson = (text: string): Book => parseProject(text).book

// ---- relinking -------------------------------------------------------------------------------------

export interface RelinkResult {
  book: Book
  /** relPaths of photos for which no file in the folder looks like a match. */
  missing: string[]
  /** relPaths of photos that several files could be (same name + size, or same time + size): not guessed. */
  ambiguous: string[]
  /** relPaths found at the same path but with another size: matched, but the file was probably replaced. */
  changed: string[]
  /** Photos found again under another path. */
  relinked: { from: string; to: string }[]
}

const baseName = (p: string): string => p.slice(p.lastIndexOf('/') + 1).toLowerCase()

/**
 * Matches the book's photos to the files now in the folder: same relPath first (any size), then same file name
 * + size, then same takenAt + size, then (when neither has a time) the same size and kind. All but the first only accept a one-to-one match: when several files fit one
 * photo (and they are not the same one, see `firstOf`), or several photos fit one file, nothing is guessed and the photo is listed as ambiguous. A file is
 * claimed by at most one photo. Photos that match nothing keep their id; they render as "Photo missing".
 */
export function relink(book: Book, items: MediaItem[]): RelinkResult {
  const free = new Set(items)
  const matched = new Map<PhotoRef, MediaItem>()
  const candidates = new Set<PhotoRef>() // had a fuzzy candidate that was not unique
  const changed: string[] = []

  for (const p of book.photos) {
    const hit = [...free].find((it) => it.relPath === p.relPath)
    if (!hit) continue
    matched.set(p, hit); free.delete(hit)
    if (hit.size !== p.size) changed.push(p.relPath)
  }
  // Sizes of undated photos already found: a new file of that size may be a copy of one of them.
  const shared = new Set([...matched].flatMap(([p, it]) => (p.takenAt === null || it.takenAt === null ? [p.size, it.size] : [])))
  const fuzzy: ((p: PhotoRef, it: MediaItem) => boolean)[] = [
    (p, it) => it.size === p.size && baseName(it.relPath) === baseName(p.relPath),
    (p, it) => it.size === p.size && p.takenAt !== null && it.takenAt === p.takenAt,
    (p, it) => p.takenAt === null && it.takenAt === null && it.size === p.size && it.size > 0 && it.kind === kindFromPath(p.relPath) && !shared.has(it.size),
  ]
  const byId = new Map(items.map((it) => [it.id, it]))
  /**
   * In a download from Google Photos a photo is in its album and in its year. When all lead to one file, because they stand
   * back for each other or for the same edited copy, they are one photo, and the one nearest to that file is the album's.
   */
  function firstOf(fit: MediaItem[]): MediaItem | null {
    const far = fit.map((it) => {
      let at = it, steps = 0
      for (let next; at.standIn !== undefined && steps < 9 && (next = byId.get(at.standIn)); steps++) at = next
      return { it, root: at, steps }
    })
    const least = Math.min(...far.map((f) => f.steps)), first = far.filter((f) => f.steps === least)
    return first.length === 1 && far.every((f) => f.root === far[0].root) ? first[0].it : null
  }
  for (const rule of fuzzy) {
    const pending = book.photos.filter((p) => !matched.has(p))
    const cands = new Map(pending.map((p) => {
      const fit = [...free].filter((it) => rule(p, it))
      const one = fit.length > 1 && firstOf(fit)
      return [p, one ? [one] : fit]
    }))
    const uses = new Map<MediaItem, number>()
    for (const list of cands.values()) for (const it of list) uses.set(it, (uses.get(it) ?? 0) + 1)
    for (const [p, list] of cands) {
      if (list.length === 1 && uses.get(list[0]) === 1) { matched.set(p, list[0]); free.delete(list[0]) }
      else if (list.length) candidates.add(p)
    }
  }

  const remap = new Map<string, string>()
  const missing: string[] = []
  const ambiguous: string[] = []
  const relinked: RelinkResult['relinked'] = []
  const photos = book.photos.map((p) => {
    const it = matched.get(p)
    if (!it) { (candidates.has(p) ? ambiguous : missing).push(p.relPath); return p }
    if (it.relPath === p.relPath && it.size === p.size && it.takenAt === p.takenAt && p.id === it.id) return p
    if (p.id !== it.id) remap.set(p.id, it.id)
    if (it.relPath !== p.relPath) relinked.push({ from: p.relPath, to: it.relPath })
    return refOf(it.id, it, p)
  })
  const result = { missing, ambiguous, changed, relinked }
  if (!remap.size && photos.every((p, i) => p === book.photos[i])) return { book, ...result }

  const re = (id: string) => remap.get(id) ?? id
  const reElement = (e: Element): Element => (e.type === 'photo' && remap.has(e.photoId) ? { ...e, photoId: re(e.photoId) } : e)
  const reStrip = (c: BackChoice): BackChoice => (c.keptStrip ? { ...c, keptStrip: c.keptStrip.map(reElement) } : c)
  /** A cover's choice with the photos it remembers under their new ids. */
  const reCover = <C extends BackChoice>(c: C): C => ({
    ...c,
    ...(c.photoIds ? { photoIds: c.photoIds.map(re) } : {}),
    ...(c.placedIds ? { placedIds: c.placedIds.map(re) } : {}),
    ...(c.keptPhotoId !== undefined ? { keptPhotoId: re(c.keptPhotoId) } : {}),
    ...(c.photoLooks ? { photoLooks: Object.fromEntries(Object.entries(c.photoLooks).map(([id, look]) => [re(id), look])) } : {}),
  })
  return {
    ...result,
    book: {
      ...book,
      photos,
      ...(book.cover ? { cover: reCover(book.cover) } : {}),
      ...(book.backCover ? { backCover: reStrip(reCover(book.backCover)) } : {}),
      picks: book.picks.map(re),
      crew: book.crew.map((c) => {
        const face = c.facePhotoId && remap.has(c.facePhotoId), cover = c.coverPhotoId && remap.has(c.coverPhotoId)
        return face || cover ? { ...c, ...(face ? { facePhotoId: re(c.facePhotoId!) } : {}), ...(cover ? { coverPhotoId: re(c.coverPhotoId!) } : {}) } : c
      }),
      pages: book.pages.map((pg) => ({
        ...pg,
        ...(pg.bgPhotoId && remap.has(pg.bgPhotoId) ? { bgPhotoId: re(pg.bgPhotoId) } : {}),
        elements: pg.elements.map(reElement),
      })),
    },
  }
}

/**
 * Whether a saved book of a same-name folder is about these photos: at least half of its photos are here with the
 * same size (same path, or same file name after a move), or at least SHARED_PHOTOS_ENOUGH of them are (so deleting most
 * of a trip's photos does not orphan its draft). Two different trips in folders both called "Photos" easily share
 * a name like IMG_0001.JPG, but not its size, let alone several. A friend's photos don't count when nothing is left in
 * their folder. A book with no photos cannot be told apart from another trip's, so it is not claimed, unless it has a
 * name for a folder that holds photos now: then copying a friend's into an empty trip was cut off.
 */
export function sharesPhotos(book: Pick<Book, 'photos' | 'folders'>, items: readonly { relPath: string; size: number }[]): boolean {
  const { photos, folders = [] } = book, isHere = (f: { path: string }) => items.some((i) => isBelow(i.relPath, f.path))
  if (!photos.length) return folders.some(isHere)
  const enough = (among: Book['photos']) => { const here = photosHere({ photos: among }, items); return here > 0 && (here * 2 >= among.length || here >= SHARED_PHOTOS_ENOUGH) }
  if (enough(photos)) return true
  const gone = new Set(folders.filter((f) => !isHere(f)).map((f) => f.path))
  return gone.size > 0 && enough(photos.filter((p) => !gone.has(personOf(p.relPath, folders)?.path ?? '')))
}
export const SHARED_PHOTOS_ENOUGH = 5
/** The stricter form: every photo of the book is here, or at least SHARED_PHOTOS_ENOUGH of them. */
export function photosAllIn(book: Pick<Book, 'photos'>, items: readonly { relPath: string; size: number }[]): boolean {
  const here = photosHere(book, items)
  return here > 0 && (here === book.photos.length || here >= SHARED_PHOTOS_ENOUGH)
}
function photosHere(book: Pick<Book, 'photos'>, items: readonly { relPath: string; size: number }[]): number {
  const exact = new Set(items.map((i) => `${i.relPath}|${i.size}`))
  const named = new Set(items.map((i) => `${baseName(i.relPath)}|${i.size}`))
  return book.photos.filter((p) => exact.has(`${p.relPath}|${p.size}`) || named.has(`${baseName(p.relPath)}|${p.size}`)).length
}

/**
 * The book's photo list brought up to date with the folder: photos added since are added (so travelbook.json
 * records their size and time, and a later rename can be relinked), known ones get their current size and time,
 * and photos no longer in the folder stay listed. The same book when nothing changed.
 */
export function withPhotos(book: Book, items: MediaItem[]): Book {
  const byId = new Map(items.map((i) => [i.id, i]))
  let changed = false
  const photos = book.photos.map((p) => {
    const it = byId.get(p.id)
    if (!it || (it.size === p.size && it.takenAt === p.takenAt && it.relPath === p.relPath)) return p
    changed = true
    return refOf(p.id, it, p)
  })
  const known = new Set(book.photos.map((p) => p.id))
  for (const it of items) {
    if (known.has(it.id)) continue
    changed = true
    photos.push(refOf(it.id, it))
  }
  return changed ? { ...book, photos } : book
}

// ---- which saved copy to offer ---------------------------------------------------------------------

export interface Candidate { source: 'file' | 'autosave'; book: Book; savedAt: string | null }

const time = (s: string | null): number => { const t = s ? Date.parse(s) : NaN; return Number.isNaN(t) ? -Infinity : t }

/**
 * travelbook.json and the browser's autosave can both exist: the newer one is offered by default and the
 * other stays available. An autosave that holds the same book as the file is not a second choice.
 */
export function startChoice(
  file: { book: Book; savedAt: string | null } | null,
  auto: { book: Book; savedAt: string } | null,
): { primary: Candidate; alternate: Candidate | null } | null {
  const f: Candidate | null = file && { source: 'file', ...file }
  const a: Candidate | null = auto && { source: 'autosave', ...auto }
  if (!f || !a) { const one = f ?? a; return one && { primary: one, alternate: null } }
  if (toJson(f.book) === toJson(a.book)) return { primary: f, alternate: null }
  return time(a.savedAt) > time(f.savedAt) ? { primary: a, alternate: f } : { primary: f, alternate: a }
}
