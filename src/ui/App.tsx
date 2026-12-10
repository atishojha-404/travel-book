// Interim Open screen: pick a trip folder, stream its thumbnails, then "Build book" (auto-pick +
// auto-layout) into the editor. Reopening a folder restores its autosaved book. Task 8 replaces
// this with the real Pick / Crew flow.
import { useEffect, useMemo, useRef, useState } from 'react'
import { autoLayout } from '../core/layout/diary'
import type { MediaItem } from '../core/media'
import { newBook, type Book } from '../core/model'
import { pickPhotos, type Features } from '../core/score'
import { hasFolderWriteAccess, pickFolder, type TripFolder } from '../platform/folder'
import { errorText, scanFolder, type ScanFailure, type ScanResult } from '../platform/scan'
import { cacheThumb, getThumb, loadAutosave } from '../platform/store'
import { ThumbnailQueue, type Thumb } from '../platform/thumbs'
import { createAssetSource } from './assets'
import { Editor } from './Editor/Editor'
import { BookProvider } from './useBook'

export const PICKS_PER_DAY = 8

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
  const [key, setKey] = useState<string | null>(null)
  const [editing, setEditing] = useState<Book | null>(null)
  const editingRef = useRef(false)
  // Per photo: settles once its thumbnail is cached, so the editor can wait for it.
  const ready = useRef(new Map<string, Promise<unknown>>())
  const features = useRef(new Map<string, Features>())

  const assets = useMemo(() => (folder && key
    ? createAssetSource({ folder, folderKey: key, thumbReady: (id) => ready.current.get(id) })
    : null), [folder, key])

  function edit(b: Book) {
    editingRef.current = true
    pending.current = []
    setThumbs(new Map()) // the editor loads thumbnails per visible page; drop the grid's copies
    setEditing(b)
  }

  function build() {
    if (!folder) return
    const picks = pickPhotos(items, features.current, {}, PICKS_PER_DAY)
    const b: Book = {
      ...newBook(folder.name, ''),
      photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: i.size, takenAt: i.takenAt })),
      picks,
    }
    edit(autoLayout(b, items))
  }

  useEffect(() => () => { run.current++; queue.current?.dispose() }, [])

  // Batch thumbnail arrivals into one render per frame.
  function addThumb(t: Thumb) {
    features.current.set(t.id, t.features)
    if (editingRef.current) return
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
    setKey(null); setEditing(null); editingRef.current = false
    ready.current = new Map(); features.current = new Map()

    let scan: ScanResult
    try { scan = await scanFolder(f) } catch (e) {
      if (live()) { setError(`Could not read the folder: ${errorText(e)}`); setPhase('done') }
      return
    }
    if (!live()) return
    setItems(scan.items)
    setFailures(scan.failures)
    setKey(scan.key)
    setPhase('thumbnails')

    const jobs = scan.items.map(async (item) => {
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
    })
    scan.items.forEach((item, i) => ready.current.set(item.id, jobs[i]))

    const saved = await loadAutosave(scan.key).catch(() => null)
    if (saved && live()) edit(saved.book)

    await Promise.all(jobs)
    if (live()) setPhase('done')
  }

  if (editing && key && assets) {
    return (
      <BookProvider key={key} initial={editing} folderKey={key}>
        <Editor assets={assets} />
      </BookProvider>
    )
  }

  return (
    <main style={{ padding: 24, maxWidth: 1126, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
      <h1>Travel Book</h1>
      <button type="button" onClick={open}>Open trip folder</button>
      {!hasFolderWriteAccess() && <p>This browser opens folders read-only; the book will be downloaded instead of saved into the folder.</p>}
      {' '}
      <button type="button" onClick={build} disabled={phase !== 'done' || thumbs.size === 0}>Build book</button>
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
