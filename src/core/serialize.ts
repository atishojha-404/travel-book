// travelbook.json: reading, writing, validating and relinking a saved book.
// The file is the Book itself ("version": 1) plus two optional top-level extras that are not part of the
// Book: `savedAt` (ISO time of the save, used to tell a newer autosave from the file) and `userStickerData`
// (sticker id -> data URL, embedded when the book is downloaded from a read-only folder).
import type { MediaItem } from './media'
import type { Book, PhotoRef } from './model'

export class InvalidProject extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidProject'
  }
}

export interface Project { book: Book; savedAt: string | null; userStickerData: Record<string, string> }
export interface ToJsonOptions { savedAt?: string; userStickerData?: Record<string, string> }

// ---- writing ---------------------------------------------------------------------------------------

const TOP_ORDER = [
  'version', 'savedAt', 'title', 'author', 'dateRange', 'theme', 'trim', 'bleed', 'safe', 'gutterSafe',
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

// ---- reading ---------------------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const isBox = (v: unknown): boolean => isObj(v) && isNum(v.x) && isNum(v.y) && isNum(v.w) && isNum(v.h)

const ELEMENT_TYPES = ['photo', 'text', 'sticker', 'tape', 'stamp']
const PAGE_KINDS = ['cover', 'crew', 'dedication', 'content', 'notes', 'back']
const BACKGROUNDS = ['lined', 'kraft', 'plain']

function fail(what: string): never {
  throw new InvalidProject(`This file is not a usable Travel Book project: ${what}.`)
}

function validate(o: Record<string, unknown>): void {
  const need = (ok: boolean, field: string) => { if (!ok) fail(`"${field}" is missing or wrong`) }
  need(isStr(o.title), 'title')
  need(isStr(o.author), 'author')
  need(o.dateRange === null || (Array.isArray(o.dateRange) && o.dateRange.length === 2 && o.dateRange.every(isStr)), 'dateRange')
  need(o.theme === 'diary', 'theme')
  need(isObj(o.trim) && isNum(o.trim.w) && isNum(o.trim.h) && isStr(o.trim.preset), 'trim')
  need(isNum(o.bleed), 'bleed')
  need(isNum(o.safe), 'safe')
  need(isNum(o.gutterSafe), 'gutterSafe')
  need(Array.isArray(o.photos) && o.photos.every((p) => isObj(p) && isStr(p.id) && isStr(p.relPath) && isNum(p.size) && (p.takenAt === null || isStr(p.takenAt))), 'photos')
  need(Array.isArray(o.picks) && o.picks.every(isStr), 'picks')
  need(Array.isArray(o.crew) && o.crew.every((c) => isObj(c) && isStr(c.id) && isStr(c.name)), 'crew')
  need(Array.isArray(o.pages), 'pages')
  need(isObj(o.cameraOffsetsMin) && Object.values(o.cameraOffsetsMin).every(isNum), 'cameraOffsetsMin')
  need(Array.isArray(o.userStickers) && o.userStickers.every((s) => isObj(s) && isStr(s.id) && isStr(s.relPath)), 'userStickers')
  ;(o.pages as unknown[]).forEach((p, i) => {
    if (!isObj(p) || !isStr(p.id) || !PAGE_KINDS.includes(p.kind as string) || !BACKGROUNDS.includes(p.background as string) || !Array.isArray(p.elements)) {
      fail(`page ${i + 1} is damaged`)
    }
    p.elements.forEach((e: unknown, j: number) => {
      if (!isObj(e) || !isStr(e.id) || !ELEMENT_TYPES.includes(e.type as string) || !isBox(e.box) || !isNum(e.rotation)) {
        fail(`page ${i + 1}, element ${j + 1} is damaged`)
      }
      if (e.type === 'photo' && (!isStr(e.photoId) || !isBox(e.crop))) fail(`page ${i + 1}, element ${j + 1} (photo) is damaged`)
    })
  })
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
  validate(raw)
  const { savedAt, userStickerData, ...book } = raw
  const data: Record<string, string> = {}
  if (isObj(userStickerData)) for (const [k, d] of Object.entries(userStickerData)) if (isStr(d)) data[k] = d
  return { book: book as unknown as Book, savedAt: isStr(savedAt) ? savedAt : null, userStickerData: data }
}

export const fromJson = (text: string): Book => parseProject(text).book

// ---- relinking -------------------------------------------------------------------------------------

export interface RelinkResult {
  book: Book
  /** relPaths of photos that are still not in the folder. */
  missing: string[]
  /** Photos found again under another path. */
  relinked: { from: string; to: string }[]
}

const baseName = (p: string): string => p.slice(p.lastIndexOf('/') + 1).toLowerCase()

/**
 * Matches the book's photos to the files now in the folder: same relPath first, then same file name + size,
 * then same takenAt + size (a rename or move keeps both). A file is claimed by at most one photo. Photos that
 * match nothing keep their id and are listed in `missing`; they render as "Photo missing".
 */
export function relink(book: Book, items: MediaItem[]): RelinkResult {
  const free = new Set(items)
  const matched = new Map<PhotoRef, MediaItem>()
  const rules: ((p: PhotoRef, it: MediaItem) => boolean)[] = [
    (p, it) => it.relPath === p.relPath,
    (p, it) => it.size === p.size && baseName(it.relPath) === baseName(p.relPath),
    (p, it) => it.size === p.size && p.takenAt !== null && it.takenAt === p.takenAt,
  ]
  for (const rule of rules) {
    for (const p of book.photos) {
      if (matched.has(p)) continue
      const hit = [...free].find((it) => rule(p, it))
      if (hit) { matched.set(p, hit); free.delete(hit) }
    }
  }

  const remap = new Map<string, string>()
  const missing: string[] = []
  const relinked: RelinkResult['relinked'] = []
  const photos = book.photos.map((p) => {
    const it = matched.get(p)
    if (!it) { missing.push(p.relPath); return p }
    if (it.relPath === p.relPath && p.id === it.id) return p
    remap.set(p.id, it.id)
    if (it.relPath !== p.relPath) relinked.push({ from: p.relPath, to: it.relPath })
    return { id: it.id, relPath: it.relPath, size: it.size, takenAt: it.takenAt }
  })
  if (!remap.size && photos.every((p, i) => p === book.photos[i])) return { book, missing, relinked }

  const re = (id: string) => remap.get(id) ?? id
  return {
    missing, relinked,
    book: {
      ...book,
      photos,
      picks: book.picks.map(re),
      crew: book.crew.map((c) => (c.facePhotoId && remap.has(c.facePhotoId) ? { ...c, facePhotoId: re(c.facePhotoId) } : c)),
      pages: book.pages.map((pg) => ({
        ...pg,
        elements: pg.elements.map((e) => (e.type === 'photo' && remap.has(e.photoId) ? { ...e, photoId: re(e.photoId) } : e)),
      })),
    },
  }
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
