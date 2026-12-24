// The pictures of the photo being looked at and of the next ones. The small one (the thumbnail) is there at once; a
// sharper one, made for the size of the screen, follows. Only what is asked for is kept: a phone has no room for more.
import { useEffect, useRef, useState } from 'react'
import { useAssets, type AssetSource } from './assets'
import { THUMB_EDGE } from '../platform/thumbnail'

export interface Picture { url: string; /** Width by height. */ ratio: number; sharp?: string }

const EDGE_STEP = 512
const EDGE_MAX = 2560
/** The long side a photo needs to be sharp in a box of w x h CSS px; 0 when the thumbnail is enough. In steps, so that a slightly other window doesn't make it all again. */
export function sharpEdge(w: number, h: number, density: number): number {
  const need = Math.max(w, h) * density
  return need <= THUMB_EDGE ? 0 : Math.min(EDGE_MAX, Math.ceil(need / EDGE_STEP) * EDGE_STEP)
}

/** Its shape, by which the page can give it its place before it is drawn; null when it is no picture. */
const shapeOf = (url: string): Promise<number | null> => new Promise((ok) => {
  const img = new Image()
  img.onload = () => ok(img.naturalWidth / img.naturalHeight || null)
  img.onerror = () => ok(null)
  img.src = url
})

class Shelf {
  private small = new Map<string, { url: string; ratio: number } | null | 'coming'>()
  private sharp = new Map<string, { url: string; edge: number }>()
  private failed = new Set<string>()
  private wanted: { small: readonly string[]; sharp: readonly string[]; edge: number } = { small: [], sharp: [], edge: 0 }
  private drawing = false
  private readonly changed: () => void

  constructor(changed: () => void) { this.changed = changed }

  get(id: string): Picture | null | undefined {
    const s = this.small.get(id)
    if (s === 'coming' || !s) return s === null ? null : undefined
    const sharp = this.sharp.get(id)?.url
    return sharp ? { ...s, sharp } : s
  }

  want(assets: AssetSource, small: readonly string[], sharp: readonly string[], edge: number): void {
    this.wanted = { small, sharp, edge }
    for (const id of this.small.keys()) if (!small.includes(id)) this.small.delete(id)
    for (const [id, { url }] of this.sharp) if (!sharp.includes(id)) { URL.revokeObjectURL(url); this.sharp.delete(id) }
    for (const id of small) if (!this.small.has(id)) void this.load(assets, id)
    void this.draw(assets)
  }

  private async load(assets: AssetSource, id: string) {
    this.small.set(id, 'coming')
    const url = await assets.photoUrl(id).catch(() => null), ratio = url && await shapeOf(url)
    if (!this.wanted.small.includes(id)) return
    this.small.set(id, url && ratio ? { url, ratio } : null)
    this.changed()
  }

  /** One at a time, and what is wanted by then, not when it was asked for: someone quick has gone on. */
  private async draw(assets: AssetSource) {
    if (this.drawing || !assets.bigPhoto) return
    this.drawing = true
    for (;;) {
      const { sharp, edge } = this.wanted
      const id = sharp.find((x) => (this.sharp.get(x)?.edge ?? 0) < edge && !this.failed.has(x) && this.small.get(x) !== null)
      if (id === undefined) break
      const blob = await assets.bigPhoto(id, edge).catch(() => null)
      if (!blob) this.failed.add(id)
      else if (this.wanted.sharp.includes(id)) {
        const old = this.sharp.get(id)
        this.sharp.set(id, { url: URL.createObjectURL(blob), edge })
        this.changed()
        if (old) URL.revokeObjectURL(old.url)
      }
    }
    this.drawing = false
  }

  clear(): void {
    this.wanted = { small: [], sharp: [], edge: 0 }
    for (const { url } of this.sharp.values()) URL.revokeObjectURL(url)
    this.sharp.clear(); this.small.clear()
  }
}

/**
 * Looks a photo's picture up: undefined while it is loading, null when it can't be read. `small` are the photos to have
 * ready, `sharp` those among them to have sharp, in the order they are needed, `edge` px on their long side.
 */
export function usePictures(small: readonly string[], sharp: readonly string[], edge: number): (id: string) => Picture | null | undefined {
  const assets = useAssets(), [, tick] = useState(0)
  const ref = useRef<Shelf | null>(null)
  const shelf = ref.current ??= new Shelf(() => tick((n) => n + 1))
  useEffect(() => { shelf.want(assets, small, edge ? sharp : [], edge) }, [shelf, assets, small.join('\n'), sharp.join('\n'), edge]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => shelf.clear(), [shelf])
  return (id) => shelf.get(id)
}
