// Saved looks, kept in the browser (IndexedDB via idb-keyval, its own small database). A look is only the style,
// cover, page size, papers, frame and filter, print-shop settings: never anything about a trip.
// Whatever is read back is untrusted and checked like a book is, so a damaged record is left out.
import { createStore, del, delMany, getMany, keys, set, type UseStore } from 'idb-keyval'
import { withRoom } from '../offline/room'
import type { Look } from '../core/bookLook'
import { lookOf } from '../core/bookLook'
import type { MediaItem } from '../core/media'
import type { Book } from '../core/model'
import { cleanLook } from '../core/serialize'
import { readProjectText } from './project'

export interface SavedLook { id: string; name: string; savedAt: number; look: Look }

export const LOOKS_MAX = 20
export const LOOK_NAME_MAX = 60
export const LOOKS_FULL = 'You can keep 20 looks. Delete one to save this one.'
const NOT_A_FILE = "This isn't a Travel Book file."

let store: UseStore | null = null
const lookStore = () => (store ??= createStore('travel-book-looks', 'looks'))

const clean = (name: string): string => name.trim().slice(0, LOOK_NAME_MAX)

export const defaultLookName = (book: Book): string => clean(book.title) || 'My look'

function readRecord(v: unknown): SavedLook | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id || typeof r.name !== 'string' || !clean(r.name) || typeof r.savedAt !== 'number' || !Number.isFinite(r.savedAt)) return null
  const look = cleanLook(r.look)
  return look ? { id: r.id, name: clean(r.name), savedAt: r.savedAt, look } : null
}

/** Newest first. */
export async function listLooks(): Promise<SavedLook[]> {
  const ks = await keys(lookStore())
  if (!ks.length) return []
  const rows = await getMany<unknown>(ks, lookStore())
  return rows.flatMap((r) => { const s = readRecord(r); return s ? [s] : [] }).sort((a, b) => b.savedAt - a.savedAt)
}

export async function saveLook(name: string, look: Look): Promise<SavedLook> {
  const n = clean(name)
  if (!n) throw new Error('A look needs a name.')
  // Damaged records are never listed, so they must not count against the cap: clear them first.
  const ks = await keys(lookStore())
  const rows = await getMany<unknown>(ks, lookStore())
  const bad = ks.filter((_, i) => !readRecord(rows[i]))
  if (bad.length) await delMany(bad, lookStore())
  if (ks.length - bad.length >= LOOKS_MAX) throw new Error(LOOKS_FULL)
  const saved: SavedLook = { id: crypto.randomUUID(), name: n, savedAt: Date.now(), look }
  await withRoom(() => set(saved.id, saved, lookStore()))
  return saved
}

const lastRename = new Map<string, symbol>()
export async function renameLook(id: string, name: string): Promise<void> {
  const n = clean(name)
  if (!n) throw new Error('A look needs a name.')
  const me = Symbol()
  lastRename.set(id, me)
  await withRoom(async () => {
    const [old] = await getMany<unknown>([id], lookStore())
    const rec = readRecord(old)
    // Nor when it was deleted or named again while this waited for room.
    if (rec && lastRename.get(id) === me) await set(id, { ...rec, name: n }, lookStore())
  })
}

export async function deleteLook(id: string): Promise<void> {
  lastRename.delete(id)
  await del(id, lookStore())
}

/** A file's photos as far as it knows them, enough to tell that there are small photos the back could show. */
const photosOf = (book: Book): MediaItem[] =>
  book.photos.map((p) => ({ ...p, kind: 'jpg', camera: null, orientation: 1, width: 0, height: 0 }))

/** The look of another book's file, named for its title. Anything that does not read as a Travel Book file gives one message. */
export function lookFromFile(text: string): { ok: true; name: string; look: Look } | { ok: false; message: string } {
  try {
    const r = readProjectText(text)
    if (r.kind !== 'ok') return { ok: false, message: NOT_A_FILE }
    const book = r.project.book
    return { ok: true, name: defaultLookName(book), look: lookOf(book, photosOf(book)) }
  } catch {
    return { ok: false, message: NOT_A_FILE }
  }
}
