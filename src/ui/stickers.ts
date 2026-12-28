// Bundled Twemoji stickers (public/stickers/, CC-BY 4.0) and the drag-and-drop payload type.
import { useEffect, useState } from 'react'
import { loadFile } from '../platform/latePart'
import { publicUrl } from '../platform/publicUrl'

export interface StickerDef { id: string; label: string; category: string; file: string }

export const STICKER_MIME = 'application/x-travelbook-sticker'
export const STICKER_CATEGORIES = ['travel', 'outdoors', 'food', 'emotions', 'flags'] as const

/** URL of a bundled sticker ('tw:<codepoints>'); null for user stickers or unknown prefixes. */
export function bundledStickerUrl(stickerId: string): string | null {
  const m = /^tw:([0-9a-f]+(?:-[0-9a-f]+)*)$/.exec(stickerId)
  return m ? publicUrl(`stickers/${m[1]}.svg`) : null
}

let manifest: Promise<StickerDef[]> | null = null

export function loadStickerManifest(): Promise<StickerDef[]> {
  manifest ??= loadFile(publicUrl('stickers/index.json'))
    .then((r) => (r.ok ? (r.json() as Promise<StickerDef[]>) : []))
    .catch(() => { manifest = null; return [] })
  return manifest
}

export function useStickerManifest(given?: StickerDef[]): StickerDef[] {
  const [list, setList] = useState<StickerDef[]>(given ?? [])
  useEffect(() => {
    if (given) { setList(given); return }
    let live = true
    loadStickerManifest().then((l) => { if (live) setList(l) })
    return () => { live = false }
  }, [given])
  return list
}
