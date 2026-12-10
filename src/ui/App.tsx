// Interim Open screen: pick a trip folder and stream its thumbnails. Task 7 builds the real UI on top.
import { useEffect, useRef, useState } from 'react'
import type { MediaItem } from '../core/media'
import { hasFolderWriteAccess, pickFolder, type TripFolder } from '../platform/folder'
import { errorText, scanFolder, type ScanFailure, type ScanResult } from '../platform/scan'
import { cacheThumb, getThumb } from '../platform/store'
import { ThumbnailQueue, type Thumb } from '../platform/thumbs'

type Failure = ScanFailure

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
  const run = useRef(0)

  useEffect(() => () => { run.current++; queue.current?.dispose() }, [])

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
    // Each open gets a token; results from an older open (still settling) are dropped.
    const token = ++run.current
    const live = () => run.current === token
    queue.current?.dispose()
    const q = (queue.current = new ThumbnailQueue())
    pending.current = []
    setFolder(f); setItems([]); setThumbs(new Map()); setFailures([]); setPhase('scanning')

    let scan: ScanResult
    try { scan = await scanFolder(f) } catch (e) {
      if (live()) { setError(`Could not read the folder: ${errorText(e)}`); setPhase('done') }
      return
    }
    if (!live()) return
    setItems(scan.items)
    setFailures(scan.failures)
    setPhase('thumbnails')

    await Promise.all(scan.items.map(async (item) => {
      try {
        let t = await getThumb(scan.key, item.id).catch(() => null)
        if (!t) {
          t = await q.enqueue(item, () => scan.files.get(item.id)!.file())
          await cacheThumb(scan.key, item.id, t).catch(() => {})
        }
        if (live()) addThumb(t) // pending was reset by open(), so batches only hold live results
      } catch (err) {
        if (live()) setFailures((fs) => [...fs, { id: item.id, kind: item.kind, error: errorText(err) }])
      }
    }))
    if (live()) setPhase('done')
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
