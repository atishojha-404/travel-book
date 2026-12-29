// Whose photos are below which folder of the trip: friends' photos lie in folders of their own, and the book has a name
// for each (`Book.folders`). The clock of a friend's camera is corrected apart from the owner's of the same model: below
// a named folder a camera is called by the folder's path and its own name, here and in `Book.cameraOffsetsMin`.
import { graphemes } from './graphemes'
import { dayOf, type MediaItem } from './media'
import type { Book, PersonFolder } from './model'
import type { Op } from './ops'
import { datedItems } from './photoDates'

export const MAX_PEOPLE = 20
/** In code points, which every browser counts alike. */
export const MAX_PERSON_NAME = 60
const MAX_PATH = 1000

// ---- people and paths ------------------------------------------------------------------------------

const nfc = (s: string): string => s.normalize('NFC')
/**
 * Whether a path is below a folder, as `José/`. Some drives give names back with their accents taken apart, so the two
 * ways to write one count as the same, wherever paths are compared here.
 */
export const isBelow = (relPath: string, path: string): boolean =>
  relPath.startsWith(path) || (/[^ -~]/.test(path) && nfc(relPath).startsWith(nfc(path)))
/** Whether two folders are one, but for how their accents are written. */
export const isSameFolder = (a: string, b: string): boolean => a === b || nfc(a) === nfc(b)
const depth = (path: string): number => path.split('/').length
/** What follows the folder in a path below it. */
const inside = (relPath: string, path: string): string => relPath.split('/').slice(depth(path) - 1).join('/')

/** The named folder a path is in: of those one in another, the innermost. */
export function personOf(relPath: string, folders: readonly PersonFolder[] = []): PersonFolder | null {
  let best: PersonFolder | null = null
  for (const f of folders) {
    if (!isBelow(relPath, f.path)) continue
    const more = best ? depth(f.path) - depth(best.path) : 1
    // Two that differ only in how an accent is written can lie side by side on some drives.
    if (more > 0 || (more === 0 && relPath.startsWith(f.path))) best = f
  }
  return best
}

/** The scanned photos with whose they are (`from`), and that before their camera's name. The same list when there is nothing to add. */
export function withPeople(items: MediaItem[], folders?: readonly PersonFolder[]): MediaItem[] {
  if (!folders?.length) return items
  let changed = false
  const out = items.map((i) => {
    const path = i.from === undefined && personOf(i.relPath, folders)?.path
    if (!path) return i
    changed = true
    return { ...i, from: path, camera: i.camera && path + i.camera }
  })
  return changed ? out : items
}

/** What a camera is called on screen: "Pixel 7 (Ravi)". */
export function cameraLabel(camera: string, folders?: readonly PersonFolder[]): string {
  const f = personOf(camera, folders)
  return f ? `${inside(camera, f.path)} (${f.name})` : camera
}

/** The folders directly in the trip folder that hold photos, those in folders of their own too. */
export function subfolders(items: readonly MediaItem[]): { path: string; count: number }[] {
  const n = new Map<string, number>()
  for (const { relPath } of items) {
    const path = relPath.slice(0, relPath.indexOf('/') + 1)
    if (path) n.set(path, (n.get(path) ?? 0) + 1)
  }
  return [...n].map(([path, count]) => ({ path, count })).sort((a, b) => a.path.localeCompare(b.path))
}

/** How many photos are on another day in `after` than in `before`. `scanned`: the photos before withPeople. */
export function daysMoved(scanned: MediaItem[], before: Book, after: Book): number {
  const days = (b: Book) => datedItems(withPeople(scanned, b.folders), b).map((i) => dayOf(i, b.cameraOffsetsMin))
  const was = days(before)
  return days(after).filter((d, k) => d !== was[k]).length
}

// ---- naming ----------------------------------------------------------------------------------------

const isPath = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= MAX_PATH && v.endsWith('/') && v.slice(0, -1).split('/').every((s) => s !== '' && s !== '.' && s !== '..')
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** The longest beginning of `s`, in whole letters, that is no longer than `max` as `length` counts. */
function cut(s: string, max: number, length: (s: string) => number): string {
  let out = '', n = 0
  for (const g of graphemes(s)) {
    n += length(g)
    if (n > max) break
    out += g
  }
  return out.trimEnd()
}
const points = (s: string): number => [...s].length

/** The saved list without what is damaged; undefined when nothing is left. */
export function cleanFolders(v: unknown): PersonFolder[] | undefined {
  if (!Array.isArray(v)) return undefined
  const out: PersonFolder[] = [], seen = new Set<string>()
  for (const f of v as unknown[]) {
    if (out.length === MAX_PEOPLE) break
    if (!f || typeof f !== 'object') continue
    const { path, name: given } = f as Record<string, unknown>
    if (!isPath(path) || seen.has(path) || typeof given !== 'string') continue
    const name = oneLine(given)
    if (!name || points(name) > MAX_PERSON_NAME) continue
    seen.add(path)
    out.push({ path, name })
  }
  return out.length ? out : undefined
}

function withFolders(b: Book, folders: PersonFolder[]): Book {
  if (folders.length) return { ...b, folders }
  const { folders: _none, ...rest } = b
  void _none
  return rest
}

/** `was`: the book to take the corrections from that counted for these cameras until now. */
function named(b: Book, path: string, name: string, cameras: readonly string[], was: Book): Book {
  const folders = b.folders ?? [], old = folders.find((f) => f.path === path)
  if (old) return old.name === name ? b : withFolders(b, folders.map((f) => (f === old ? { path, name } : f)))
  const before = personOf(path, was.folders)?.path ?? '', copied: Record<string, number> = {}
  for (const c of cameras) {
    const min = was.cameraOffsetsMin[before + c]
    // A camera may be called like something every object has.
    if (typeof min === 'number' && min && b.cameraOffsetsMin[path + c] === undefined) copied[path + c] = min
  }
  const next = withFolders(b, [...folders, { path, name }])
  return Object.keys(copied).length ? { ...next, cameraOffsetsMin: { ...b.cameraOffsetsMin, ...copied } } : next
}

/**
 * Says whose photos are below a folder, or gives them another name. `cameras`: those of the photos there, as the photos
 * call them; their corrections go on counting for them, so that no photo changes its day. None for a folder just made for
 * a friend, whose clock was never corrected. The same book when there is no name, or there are too many.
 */
export const nameFolder = (path: string, name: string, cameras: readonly string[]): Op => (b) => {
  const clean = cut(oneLine(name), MAX_PERSON_NAME, points)
  if (!clean || !isPath(path)) return b
  if ((b.folders?.length ?? 0) >= MAX_PEOPLE && !b.folders!.some((f) => f.path === path)) return b
  return named(b, path, clean, cameras, b)
}

/** The corrections of a named folder's cameras under another path, or gone with null; those of a named folder in it stay. */
function moveOffsets(b: Book, path: string, to: string | null): Record<string, number> {
  const all = Object.entries(b.cameraOffsetsMin), mine = (c: string) => personOf(c, b.folders)?.path === path
  if (!all.some(([c]) => mine(c))) return b.cameraOffsetsMin
  return Object.fromEntries(all.flatMap(([c, min]) => (!mine(c) ? [[c, min]] : to === null ? [] : [[to + inside(c, path), min]])))
}

/** Takes the name away, and the corrections given to its cameras with it (see daysMoved). The photos stay. */
export const unnameFolder = (path: string): Op => (b) =>
  !b.folders?.some((f) => f.path === path) ? b : { ...withFolders(b, b.folders.filter((f) => f.path !== path)), cameraOffsetsMin: moveOffsets(b, path, null) }

// ---- names that come and go ------------------------------------------------------------------------

const dirOf = (path: string): string => path.slice(0, path.lastIndexOf('/') + 1)

/** The longest folder that holds all of these; '' when they are apart. */
const common = (dirs: string[]): string => dirs.reduce((a, b) => {
  let same = a
  while (!b.startsWith(same)) same = dirOf(same.slice(0, -1))
  return same
})

/**
 * The folders that `path` may be now, by where its photos are. First the one in which they lie as they did in it; then
 * the longest that holds them all, as when only a folder inside it was moved out.
 */
function newHomes(path: string, moved: readonly { from: string; to: string }[]): string[] {
  if (!moved.length) return []
  const homes = moved.map(({ from, to }) => {
    const within = dirOf(inside(from, path)), dir = dirOf(to)
    return `/${dir}`.endsWith(`/${within}`) ? dir.slice(0, dir.length - within.length) : dir
  })
  return [common(homes), common(moved.map(({ to }) => dirOf(to)))]
}

/**
 * After photos were found again under other paths (see relink; `book` is the one it returned, `items` the photos as
 * scanned): a named folder that was renamed takes its name and corrections along. That is so when none of its photos are
 * at the old path and all that were found are below one other. Not when that one holds photos the book knows from
 * elsewhere: they would be given the name and the clock too. Photos in a named folder inside another count only for the
 * inner one. `lost`: the names none were found for, which stay as they are.
 */
export function moveNames(book: Book, relinked: readonly { from: string; to: string }[], items: readonly MediaItem[]): { book: Book; lost: string[] } {
  const folders = book.folders ?? [], known = new Set(book.photos.map((p) => p.relPath)), lost = new Set<string>()
  let next = book
  // The inner ones first: when one was renamed with the folder around it, its photos are no longer others' there.
  for (const { path } of [...folders].sort((a, b) => b.path.length - a.path.length)) {
    const own = (p: string) => personOf(p, folders)?.path === path
    if (items.some((i) => own(i.relPath))) continue
    const moved = relinked.filter((r) => own(r.from)), here = new Set(moved.map((r) => r.to))
    // It never had any of its own, and those of a folder inside it are there.
    if (!moved.length && items.some((i) => isBelow(i.relPath, path)) && !book.photos.some((p) => own(p.relPath))) continue
    const to = newHomes(path, moved).find((home) => {
      if (!isPath(home) || next.folders!.some((f) => f.path === home)) return false
      const then = [...next.folders!, { path: home, name: '' }]
      return !items.some((i) => known.has(i.relPath) && !here.has(i.relPath) && personOf(i.relPath, then)?.path === home)
    })
    if (to === undefined) lost.add(path)
    else next = { ...next, cameraOffsetsMin: moveOffsets(next, path, to), folders: next.folders!.map((f) => (f.path === path ? { ...f, path: to } : f)) }
  }
  return { book: next, lost: folders.filter((f) => lost.has(f.path)).map((f) => f.name) }
}

/**
 * Puts the names there are now (`folders`) on another state of the book, such as a restored version, in place of its own;
 * after moveNames, and before it learns of new photos. The photos that state knew stay on its days; one it didn't know
 * is not given the owner's corrections. `items`: as scanned.
 */
export const putNames = (folders: readonly PersonFolder[] | undefined, items: readonly MediaItem[]): Op => (b) => {
  const names = folders ?? [], known = new Set(b.photos.map((p) => p.id)), cameras = new Map<string, Set<string>>()
  for (const i of items) {
    const path = i.camera && known.has(i.id) && personOf(i.relPath, names)?.path
    if (path) cameras.set(path, (cameras.get(path) ?? new Set()).add(i.camera!))
  }
  let next = b
  for (const f of names) next = named(next, f.path, f.name, [...(cameras.get(f.path) ?? [])], b)
  for (const f of b.folders ?? []) if (!names.some((n) => n.path === f.path)) next = unnameFolder(f.path)(next)
  return names.some((f, k) => next.folders![k].path !== f.path) ? withFolders(next, [...names]) : next
}

/** The names to go on with when a book is started afresh: those whose folders still have photos. */
export const namesWithPhotos = (folders: readonly PersonFolder[] | undefined, items: readonly { relPath: string }[]): PersonFolder[] =>
  (folders ?? []).filter((f) => items.some((i) => isBelow(i.relPath, f.path)))

// ---- a folder for someone --------------------------------------------------------------------------

/** Names Windows keeps for its devices, by themselves and with anything after a dot. */
const DEVICE = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?=\s*(?:\.|$))/i
/** What the app itself keeps in the trip folder. */
const OWN = ['travelbook.json', 'travelbook.json.tmp', 'exports', 'stickers', 'versions']
/** The most a folder's name takes, in bytes; disks allow about 255, and some encrypted ones 143. */
const MAX_FOLDER_BYTES = 120
const bytes = (s: string): number => new TextEncoder().encode(s).length
/** Two names that some system takes for the same have the same key. */
const nameKey = (s: string): string => s.normalize('NFC').toLowerCase()

/** What to call the folder made for someone, as every system takes it, and none of `taken` (what is in the trip folder already). */
export function folderNameFor(name: string, taken: Iterable<string>): string {
  // Not in names on some system, unseen, or half a letter.
  let base = oneLine(name.normalize('NFC').replace(/[\p{Cc}\p{Cs}<>:"/\\|?*]/gu, ' ').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ''))
  // Chrome refuses folders that Windows would take for a shortcut.
  if (DEVICE.test(base) && base.includes('.') || /\.(?:lnk|local|scf|url)$/i.test(base)) base = oneLine(base.replace(/\./g, ' '))
  const trim = (s: string) => s.replace(/^[. ]+/, '').replace(/[. ]+$/, '')
  base = trim(cut(trim(base), MAX_FOLDER_BYTES, bytes)) || 'Friend'
  const used = new Set([...OWN, ...taken].map(nameKey))
  let out = base
  for (let n = 2; DEVICE.test(out) || used.has(nameKey(out)); n++) out = `${base} ${n}`
  return out
}

/**
 * Where in `Book.photos` those of a later reading start, after the last of `ids`: the photos of one reading are in the
 * order of their paths, each person's together, and those of the next stand behind them. Only photos in `here` count.
 */
export function laterStarts({ photos, folders }: Pick<Book, 'photos' | 'folders'>, here: ReadonlySet<string>, ids: ReadonlySet<string>): number[] {
  const last = photos.findLastIndex((p) => ids.has(p.id)), starts: number[] = []
  let prev: string | null = null
  photos.forEach((p, k) => {
    if (!here.has(p.id)) return
    if (k > last && prev !== null && (prev.localeCompare(p.relPath) > 0 || personOf(prev, folders)?.path !== personOf(p.relPath, folders)?.path)) starts.push(k)
    prev = p.relPath
  })
  return starts
}
