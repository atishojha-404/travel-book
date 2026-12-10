// IndexedDB persistence (idb-keyval): thumbnail cache and book autosave, keyed by folderKey().
import { createStore, del, get, set, type UseStore } from 'idb-keyval'
import type { Book } from '../core/model'
import type { Thumb } from './thumbnail'

// One database per store: idb-keyval creates a single object store per database.
let thumbs: UseStore | null = null
let saves: UseStore | null = null
let stickers: UseStore | null = null
const thumbStore = () => (thumbs ??= createStore('travel-book-thumbs', 'thumbs'))
const saveStore = () => (saves ??= createStore('travel-book-autosave', 'books'))
const stickerStore = () => (stickers ??= createStore('travel-book-stickers', 'stickers'))

export interface Autosave { savedAt: string; book: Book }

export function cacheThumb(folderKey: string, id: string, thumb: Thumb): Promise<void> {
  return set(`${folderKey}/${id}`, thumb, thumbStore())
}

export async function getThumb(folderKey: string, id: string): Promise<Thumb | null> {
  return (await get<Thumb>(`${folderKey}/${id}`, thumbStore())) ?? null
}

export function autosave(folderKey: string, book: Book): Promise<void> {
  return set(folderKey, { savedAt: new Date().toISOString(), book } satisfies Autosave, saveStore())
}

export async function loadAutosave(folderKey: string): Promise<Autosave | null> {
  return (await get<Autosave>(folderKey, saveStore())) ?? null
}

export function clearAutosave(folderKey: string): Promise<void> {
  return del(folderKey, saveStore())
}

/** User-uploaded sticker image (also the only copy when the trip folder is read-only). */
export function putUserSticker(folderKey: string, id: string, blob: Blob): Promise<void> {
  return set(`${folderKey}/${id}`, blob, stickerStore())
}

export async function getUserSticker(folderKey: string, id: string): Promise<Blob | null> {
  return (await get<Blob>(`${folderKey}/${id}`, stickerStore())) ?? null
}
