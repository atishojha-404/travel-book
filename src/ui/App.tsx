// Interim Open screen: pick a trip folder and stream its thumbnails. Task 7 builds the real UI on top.
import { useEffect, useRef, useState } from 'react'
import { isMediaPath, kindFromPath, readExif, type MediaItem } from '../core/media'
import { folderKey, hasFolderWriteAccess, pickFolder, type TripFile, type TripFolder } from '../platform/folder'
import { cacheThumb, getThumb } from '../platform/store'
import { ThumbnailQueue, type Thumb } from '../platform/thumbs'

interface Failure { id: string; kind: MediaItem['kind']; error: string }

const EXIF_CONCURRENCY = 8

async function mapLimit<T>(xs: T[], limit: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limit, xs.length) }, async () => { while (i < xs.length) await fn(xs[i++]) }))
}

export function App() {
  const [folder, setFolder] = useState<TripFolder | null>(null)
  const [items, setItems] = useState<MediaItem[]>([])
  const [thumbs, setThumbs] = useState<Map<string, Thumb>>(new Map())
  const [failures, setFailures] = useState<Failure[]>([])
  const [phase, setPhase] = useState<'idle' | 'scanning' | 'thumbnails' | 'done'>('idle')
  const [error, setError] = useState<string | null>(null)
  const queue = useRef<ThumbnailQueue | null>(null)
  const pending = useRef<Thumb[]>([])
  const flushScheduled = useRef(false)

  useEffect(() => () => queue.current?.dispose(), [])

  // Batch thumbnail arrivals into one render per frame.
  function addThumb(t: Thumb) {
    pending.current.push(t)
    if (flushScheduled.current) return
    flushScheduled.current = true
    requestAnimationFrame(() => {
      flushScheduled.current = false
      const batch = pending.current.splice(0)
      setThumbs((m) => { const n = new Map(m); for (const x of batch) n.set(x.id, x); return n })
    })
  }

  async function open() {
    setError(null)
    let f: TripFolder
    try { f = await pickFolder() } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(String(e))
      return
    }
    queue.current?.dispose()
    const q = (queue.current = new ThumbnailQueue())
    setFolder(f); setItems([]); setThumbs(new Map()); setFailures([]); setPhase('scanning')

    const all: TripFile[] = []
    for await (const e of f.list()) all.push(e)
    const key = folderKey(f.name, all)
    const media = all.filter((e) => isMediaPath(e.relPath)).sort((a, b) => a.relPath.localeCompare(b.relPath))

    const found: MediaItem[] = []
    await mapLimit(media, EXIF_CONCURRENCY, async (e) => {
      const file = await e.file()
      const exif = await readExif(file).catch(() => null)
      found.push({ id: e.relPath, relPath: e.relPath, size: e.size, kind: kindFromPath(e.relPath), takenAt: null, camera: null, orientation: 1, width: 0, height: 0, ...exif })
    })
    found.sort((a, b) => a.relPath.localeCompare(b.relPath))
    setItems(found)
    setPhase('thumbnails')

    const byPath = new Map(media.map((e) => [e.relPath, e]))
    await Promise.all(found.map(async (item) => {
      try {
        let t = await getThumb(key, item.id).catch(() => null)
        if (!t) {
          t = await q.enqueue(item, () => byPath.get(item.relPath)!.file())
          await cacheThumb(key, item.id, t).catch(() => {})
        }
        addThumb(t)
      } catch (err) {
        const x = err instanceof Error ? err : new Error(String(err))
        setFailures((fs) => [...fs, { id: item.id, kind: item.kind, error: `${x.name}: ${x.message}` }])
      }
    }))
    setPhase('done')
  }

  return (
    <main style={{ padding: 24 }}>
      <h1>Travel Book</h1>
      <button type="button" onClick={open}>Open trip folder</button>
      {!hasFolderWriteAccess() && <p>This browser opens folders read-only; the book will be downloaded instead of saved into the folder.</p>}
      {error && <p role="alert">{error}</p>}
      {folder && (
        <p data-testid="status" data-phase={phase}>
          {folder.name}: {thumbs.size} / {items.length} thumbnails{failures.length ? `, ${failures.length} failed` : ''}
          {phase === 'scanning' ? ' (reading photo info…)' : ''}
        </p>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
        {items.map((it) => {
          const t = thumbs.get(it.id)
          return t ? (
            <img key={it.id} data-testid="thumb" data-id={it.id} src={t.dataUrl} alt={it.relPath} title={it.relPath}
              style={{ height: 120, width: 'auto', objectFit: 'contain', background: '#0001' }} />
          ) : null
        })}
      </div>
      {failures.length > 0 && (
        <ul>
          {failures.map((f) => <li key={f.id} data-testid="thumb-error" data-kind={f.kind}>{f.id}: {f.error}</li>)}
        </ul>
      )}
    </main>
  )
}
