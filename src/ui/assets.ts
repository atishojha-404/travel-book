// Where the editor gets pixels from: photo thumbnails (IndexedDB cache) and user stickers
// (IndexedDB, else the trip folder's stickers/ directory). Injected through React context.
import { createContext, useContext, useEffect, useState } from 'react'
import { uid } from '../core/model'
import type { TripFolder } from '../platform/folder'
import { getThumb as idbGetThumb, getUserSticker, putUserSticker } from '../platform/store'
import type { Thumb } from '../platform/thumbs'
import { bundledStickerUrl } from './stickers'

export interface AssetSource {
  /** 512 px thumbnail data URL of a photo, or null if it is missing or undecodable. */
  photoUrl(photoId: string): Promise<string | null>
  /** The whole photo, upright, at most `edge` px on its long side, or null if it can't be read now. */
  bigPhoto?(photoId: string, edge: number): Promise<Blob | null>
  userStickerUrl(id: string, relPath: string): Promise<string | null>
  /** Stores an uploaded PNG/SVG sticker and returns its book.userStickers entry. */
  saveUserSticker(file: File): Promise<{ id: string; relPath: string }>
}

export interface AssetDeps {
  folder: TripFolder | null
  folderKey: string
  /** Thumbnail cache key of a photo (null: not in the folder); default `<folderKey>|<id>`. */
  thumbKey?: (photoId: string) => string | null
  getThumb?: (key: string) => Promise<Thumb | null>
  /** Resolves once a thumbnail still being generated has been cached (undefined = not pending). */
  thumbReady?: (id: string) => Promise<unknown> | undefined
  /** Makes a larger picture of a photo of the folder. */
  drawPhoto?: (photoId: string, edge: number) => Promise<Blob | null>
  putSticker?: (folderKey: string, id: string, blob: Blob) => Promise<void>
  getSticker?: (folderKey: string, id: string) => Promise<Blob | null>
}

/** Extension from the MIME type (the file name is not trusted); only PNG and SVG are accepted. */
const STICKER_EXT: Record<string, string> = { 'image/png': 'png', 'image/svg+xml': 'svg' }
const extOf = (file: File): string => {
  const ext = STICKER_EXT[file.type]
  if (!ext) throw new Error('Stickers must be PNG or SVG images.')
  return ext
}

export function createAssetSource(d: AssetDeps): AssetSource {
  const getThumb = d.getThumb ?? idbGetThumb
  const put = d.putSticker ?? putUserSticker
  const get = d.getSticker ?? getUserSticker
  const stickerUrls = new Map<string, Promise<string | null>>()


  return {
    async photoUrl(photoId) {
      try {
        const key = d.thumbKey ? d.thumbKey(photoId) : `${d.folderKey}|${photoId}`
        if (key === null) return null
        let t = await getThumb(key)
        const pending = t ? undefined : d.thumbReady?.(photoId)
        if (pending) { await pending.catch(() => {}); t = await getThumb(key) }
        return t?.dataUrl ?? null
      } catch { return null }
    },
    ...(d.drawPhoto ? { bigPhoto: (id: string, edge: number) => d.drawPhoto!(id, edge).catch(() => null) } : {}),
    userStickerUrl(id, relPath) {
      let p = stickerUrls.get(id)
      if (!p) {
        // A handful of small images at most, so the object URLs live as long as the editor.
        p = (async () => {
          const blob = (await get(d.folderKey, id).catch(() => null)) ?? (await d.folder?.getFile(relPath).catch(() => null) ?? null)
          return blob ? URL.createObjectURL(blob) : null
        })()
        stickerUrls.set(id, p)
      }
      return p
    },
    async saveUserSticker(file) {
      const id = uid()
      const relPath = `stickers/${id}.${extOf(file)}`
      // Kept in IndexedDB only: Save copies the stickers the book still uses into <trip>/stickers/, so one that was
      // added and then undone never leaves a stray file in the trip folder.
      await put(d.folderKey, id, file)
      return { id, relPath }
    },
  }
}

const none: AssetSource = {
  photoUrl: async () => null,
  userStickerUrl: async () => null,
  saveUserSticker: async () => { throw new Error('No trip folder is open') },
}

export const AssetContext = createContext<AssetSource>(none)
export const useAssets = (): AssetSource => useContext(AssetContext)

export type Loaded<T> = { state: 'loading' } | { state: 'ready'; value: T } | { state: 'missing' }

function useAsync<T>(key: string, load: () => Promise<T | null>): Loaded<T> {
  const [v, setV] = useState<{ key: string; r: Loaded<T> }>({ key, r: { state: 'loading' } })
  useEffect(() => {
    let live = true
    setV({ key, r: { state: 'loading' } })
    load().then(
      (x) => { if (live) setV({ key, r: x == null ? { state: 'missing' } : { state: 'ready', value: x } }) },
      () => { if (live) setV({ key, r: { state: 'missing' } }) },
    )
    return () => { live = false }
  }, [key])
  return v.key === key ? v.r : { state: 'loading' }
}

/** A photo's thumbnail URL; an empty id loads nothing (for a component with no photo yet, which must still call the hook). */
export function usePhotoUrl(photoId: string): Loaded<string> {
  const a = useAssets()
  return useAsync(`photo:${photoId}`, () => (photoId ? a.photoUrl(photoId) : Promise.resolve(null)))
}

export function useStickerUrl(stickerId: string, userStickers: { id: string; relPath: string }[]): Loaded<string> {
  const a = useAssets()
  const bundled = bundledStickerUrl(stickerId)
  const userId = stickerId.startsWith('user:') ? stickerId.slice(5) : null
  const rel = userId ? userStickers.find((u) => u.id === userId)?.relPath ?? null : null
  const r = useAsync(`sticker:${stickerId}:${rel}`, async () => (userId && rel ? a.userStickerUrl(userId, rel) : null))
  return bundled ? { state: 'ready', value: bundled } : r
}
