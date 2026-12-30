// IndexedDB persistence (idb-keyval): thumbnail cache, book autosave and uploaded stickers.
// The autosave is keyed by folderKey(); thumbnails per photo (folder name, path, size), so adding one photo to
// the folder does not throw away a thousand cached thumbnails.
import { clear, createStore, del, delMany, entries, get, keys, set, type UseStore } from 'idb-keyval'
import type { Backup } from '../core/backup'
import type { Book } from '../core/model'
import { withRoom } from '../offline/room'
import { isDeviceKey } from './folder'
import { isFull, putIfNone, putSafely } from './idbWrite'
import type { Thumb } from './thumbnail'
import { TripGone, deleted, onlyIfThere } from './tripGone'

// One database per store: idb-keyval creates a single object store per database.
let thumbs: UseStore | null = null
let saves: UseStore | null = null
let stickers: UseStore | null = null
const thumbStore = () => (thumbs ??= createStore('travel-book-thumbs', 'thumbs'))
const saveStore = () => (saves ??= createStore('travel-book-autosave', 'books'))
const stickerStore = () => (stickers ??= createStore('travel-book-stickers', 'stickers'))

export interface Autosave { savedAt: string; book: Book; /** What is known of the book's copies outside the browser. */ backup?: Backup }
export interface FoundAutosave extends Autosave { key: string }

// ---- thumbnails ------------------------------------------------------------------------------------

export const thumbKey = (folderName: string, item: { relPath: string; size: number }): string =>
  `${folderName}|${item.relPath}|${item.size}`

/** Keys of the old scheme, `<folderKey>/<id>`, for one folder name: orphaned since the re-keying. */
export const isLegacyThumbKey = (folderName: string, key: string): boolean =>
  key.startsWith(`${folderName}|`) && /^\d+\|\d+\//.test(key.slice(folderName.length + 1))

export function cacheThumb(key: string, thumb: Thumb): Promise<void> {
  return set(key, thumb, thumbStore())
}

export async function getThumb(key: string): Promise<Thumb | null> {
  return (await get<Thumb>(key, thumbStore())) ?? null
}

/** Deletes this folder's thumbnails cached under the old folder-wide keys. */
export async function dropLegacyThumbs(folderName: string): Promise<void> {
  const old = (await keys(thumbStore())).filter((k) => typeof k === 'string' && isLegacyThumbKey(folderName, k))
  if (old.length) await delMany(old, thumbStore())
}

// ---- autosave --------------------------------------------------------------------------------------

/** Whether a draft under `k` may be of this folder, by the folder's name. A trip kept in the browser is only ever found by its own key. */
const ofFolder = (k: string, folderName: string, folderKey: string): boolean =>
  k.startsWith(`${folderName}|`) && !isDeviceKey(k) && !isDeviceKey(folderKey)

export const isDeleted = (folderKey: string): boolean => deleted.has(folderKey)
export const markDeleted = (folderKey: string): void => { deleted.add(folderKey); overtake(folderKey) }
/** It could not be deleted after all. */
export const unmarkDeleted = (folderKey: string): void => { deleted.delete(folderKey) }

/** What becomes of the newest draft of each trip. One that is overtaken while it waits for room is not written any more, and ends as that one does. */
const newestDraft = new Map<string, { done: Promise<void> }>()
function overtake(folderKey: string) {
  const done = Promise.reject(new Error('This draft was discarded.'))
  done.catch(() => {})
  newestDraft.set(folderKey, { done })
}

/** Whether the browser keeps any book, of a folder or of a trip. */
export const hasAutosaves = async (): Promise<boolean> => (await keys(saveStore())).length > 0

export function autosave(folderKey: string, book: Book, backup?: Backup): Promise<void> {
  const draft: Autosave = { savedAt: new Date().toISOString(), book, ...(backup ? { backup } : {}) }
  const me = { done: Promise.resolve() }
  const put = () => {
    const newest = newestDraft.get(folderKey)
    if (isDeleted(folderKey)) return Promise.reject(new TripGone())
    return newest && newest !== me ? newest.done : putSafely(saveStore(), folderKey, draft)
  }
  if (isDeleted(folderKey)) return Promise.reject(new TripGone())
  newestDraft.set(folderKey, me)
  me.done = put().catch(async (e) => {
    if (!isFull(e)) throw e
    // Thumbnails can be made again, the book cannot.
    await clear(thumbStore())
    // Nor does anyone want the app kept for later at the price of their book.
    await withRoom(put, true)
  }).finally(() => onlyIfThere(folderKey, () => del(folderKey, saveStore())))
  return me.done
}

/** Keeps `book` as the draft of a folder that has none, under this key or an older one that `belongs`: never in place of newer work of another window. */
export async function firstAutosave(folderName: string, folderKey: string, book: Book, belongs: (b: Book) => boolean, backup?: Backup): Promise<void> {
  if (await findAutosave(folderName, folderKey, belongs)) return
  const draft: Autosave = { savedAt: new Date().toISOString(), book, ...(backup ? { backup } : {}) }
  const put = () => putIfNone(saveStore(), folderKey, draft)
  await put().catch(async (e) => {
    if (!isFull(e)) throw e
    await clear(thumbStore()) // as for every draft
    await withRoom(put, true)
  })
}

export async function loadAutosave(folderKey: string): Promise<Autosave | null> {
  return (await get<Autosave>(folderKey, saveStore())) ?? null
}

/**
 * The newest autosave of this folder: the one under this exact folder key, or one of a folder with the same name
 * (its photos changed since: one was added, renamed or deleted) that `belongs` accepts. Newest wins, so adding a
 * photo, editing, then removing it again does not bring back the older draft saved under the original key.
 * On a tie the exact key wins. Opening it goes through relink.
 */
export function chooseAutosave(
  folderName: string, folderKey: string, all: [IDBValidKey, Autosave][], belongs: (b: Book) => boolean = () => true,
): FoundAutosave | null {
  let best: FoundAutosave | null = null
  const time = (a: Autosave) => { const t = Date.parse(a.savedAt); return Number.isNaN(t) ? -Infinity : t }
  for (const [k, a] of all) {
    if (typeof k !== 'string' || !a?.book) continue
    const exact = k === folderKey
    if (!exact && (!ofFolder(k, folderName, folderKey) || !belongs(a.book))) continue
    if (!best || time(a) > time(best) || (exact && time(a) === time(best))) best = { key: k, ...a }
  }
  return best
}

export async function findAutosave(folderName: string, folderKey: string, belongs?: (b: Book) => boolean): Promise<FoundAutosave | null> {
  return chooseAutosave(folderName, folderKey, await entries<IDBValidKey, Autosave>(saveStore()), belongs)
}

export function clearAutosave(folderKey: string): Promise<void> {
  overtake(folderKey)
  return del(folderKey, saveStore())
}

/** Keys of every autosave of this folder: the exact key and each same-name key whose book `belongs`. */
export function folderAutosaveKeys(
  folderName: string, folderKey: string, all: [IDBValidKey, Autosave][], belongs: (b: Book) => boolean = () => true,
): string[] {
  return all.flatMap(([k, a]) => typeof k === 'string' && (k === folderKey || (ofFolder(k, folderName, folderKey) && !!a?.book && belongs(a.book))) ? [k] : [])
}

/** "Start fresh": every draft of this folder goes, so no older one comes back on the next open. */
export async function clearFolderAutosaves(folderName: string, folderKey: string, belongs?: (b: Book) => boolean): Promise<void> {
  const doomed = folderAutosaveKeys(folderName, folderKey, await entries<IDBValidKey, Autosave>(saveStore()), belongs)
  if (!doomed.includes(folderKey)) doomed.push(folderKey)
  for (const k of doomed) overtake(k)
  await delMany(doomed, saveStore())
}

// ---- user stickers ---------------------------------------------------------------------------------

/** User-uploaded sticker image (also the only copy when the trip folder is read-only). */
export function putUserSticker(folderKey: string, id: string, blob: Blob): Promise<void> {
  return withRoom(async () => {
    if (isDeleted(folderKey)) throw new TripGone()
    await putSafely(stickerStore(), `${folderKey}/${id}`, blob)
    await onlyIfThere(folderKey, () => del(`${folderKey}/${id}`, stickerStore()))
  })
}

/** Sticker ids are random UUIDs: one stored under an older key of the folder is still this sticker. */
export function stickerKeyFor(all: IDBValidKey[], folderKey: string, id: string): string | null {
  const exact = `${folderKey}/${id}`
  if (all.includes(exact)) return exact
  return (all.find((k) => typeof k === 'string' && k.endsWith(`/${id}`)) as string | undefined) ?? null
}

export async function getUserSticker(folderKey: string, id: string): Promise<Blob | null> {
  const exact = await get<Blob>(`${folderKey}/${id}`, stickerStore())
  if (exact) return exact
  const k = stickerKeyFor(await keys(stickerStore()), folderKey, id)
  return k ? ((await get<Blob>(k, stickerStore())) ?? null) : null
}

/** All that is kept here for one trip on the device: its draft, uploaded stickers and thumbnails. */
export async function clearTripData(key: string): Promise<void> {
  await clearAutosave(key)
  await delMany((await keys(stickerStore())).filter((k) => typeof k === 'string' && k.startsWith(`${key}/`)), stickerStore())
  await delMany((await keys(thumbStore())).filter((k) => typeof k === 'string' && k.startsWith(`${key}|`)), thumbStore())
}
