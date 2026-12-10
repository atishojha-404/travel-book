// Open a trip folder, stream its thumbnails, then the screens: Pick -> Crew <-> Edit (Workspace).
// Reopening a folder that has an autosaved book offers to continue it or start fresh.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { MediaItem } from '../core/media'
import { newBook, type Book } from '../core/model'
import type { Features } from '../core/score'
import { hasFolderWriteAccess, pickFolder, type TripFolder } from '../platform/folder'
import { errorText, scanFolder, type ScanFailure, type ScanResult } from '../platform/scan'
import { cacheThumb, clearAutosave, getThumb, loadAutosave, type Autosave } from '../platform/store'
import { ThumbnailQueue, type Thumb } from '../platform/thumbs'
import { createAssetSource } from './assets'
import { ResumePrompt } from './ResumePrompt'
import { BookProvider } from './useBook'
import { Workspace } from './Workspace'

type Phase = 'idle' | 'scanning' | 'thumbnails' | 'done'

const draftBook = (name: string, items: MediaItem[]): Book => ({
  ...newBook(name, ''),
  photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: i.size, takenAt: i.takenAt })),
})

export function App() {
  const [folder, setFolder] = useState<TripFolder | null>(null)
  const [items, setItems] = useState<MediaItem[]>([])
  const [videos, setVideos] = useState<string[]>([])
  const [failures, setFailures] = useState<ScanFailure[]>([])
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [resumeError, setResumeError] = useState<string | null>(null)
  const [thumbCount, setThumbCount] = useState(0)
  const [key, setKey] = useState<string | null>(null)
  const [resume, setResume] = useState<{ saved: Autosave; draft: Book } | null>(null)
  const [initial, setInitial] = useState<{ book: Book; auto: boolean } | null>(null)
  const queue = useRef<ThumbnailQueue | null>(null)
  const run = useRef(0)
  const counted = useRef(0)
  const flushScheduled = useRef(false)
  // Per photo: settles once its thumbnail is cached, so screens can wait for it.
  const ready = useRef(new Map<string, Promise<unknown>>())
  const features = useRef(new Map<string, Features>())

  const assets = useMemo(() => (folder && key
    ? createAssetSource({ folder, folderKey: key, thumbReady: (id) => ready.current.get(id) })
    : null), [folder, key])

  useEffect(() => () => { run.current++; queue.current?.dispose() }, [])

  // Thumbnails stream in by the hundred; the counter re-renders at most once per frame.
  function thumbDone(t: Thumb) {
    features.current.set(t.id, t.features)
    counted.current++
    if (flushScheduled.current) return
    flushScheduled.current = true
    requestAnimationFrame(() => { flushScheduled.current = false; setThumbCount(counted.current) })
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
    setFolder(f); setItems([]); setVideos([]); setFailures([]); setPhase('scanning'); setThumbCount(0)
    setKey(null); setResume(null); setInitial(null); setResumeError(null)
    counted.current = 0
    ready.current = new Map(); features.current = new Map()

    let scan: ScanResult
    try { scan = await scanFolder(f) } catch (e) {
      if (live()) { setError(`Could not read the folder: ${errorText(e)}`); setPhase('done') }
      return
    }
    if (!live()) return
    setItems(scan.items)
    setVideos(scan.videos)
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
        if (live()) thumbDone(t)
      } catch (err) {
        if (live()) setFailures((fs) => [...fs, { id: item.id, kind: item.kind, error: errorText(err) }])
      }
    })
    scan.items.forEach((item, i) => ready.current.set(item.id, jobs[i]))

    const draft = draftBook(f.name, scan.items)
    const saved = await loadAutosave(scan.key).catch(() => null)
    if (live()) {
      if (saved) setResume({ saved, draft })
      else setInitial({ book: draft, auto: true })
    }

    await Promise.all(jobs)
    if (live()) setPhase('done')
  }

  const status = folder && (
    <div>
      <p data-testid="status" data-phase={phase} style={{ margin: 0, fontSize: 14 }}>
        {folder.name}: {thumbCount} / {items.length} thumbnails{failures.length ? `, ${failures.length} failed` : ''}
        {phase === 'scanning' ? ' (reading photo info…)' : ''}
      </p>
      {failures.length > 0 && (
        <ul style={{ margin: '4px 0', fontSize: 13 }}>
          {failures.map((f) => <li key={f.id} data-testid="thumb-error" data-kind={f.kind}>{f.id}: {f.error}</li>)}
        </ul>
      )}
    </div>
  )

  if (resume && folder && key) {
    return (
      <ResumePrompt tripName={folder.name} savedAt={resume.saved.savedAt}
        onContinue={() => { setInitial({ book: resume.saved.book, auto: false }); setResume(null) }}
        error={resumeError}
        onStartFresh={async () => {
          // Only start fresh once the saved book is really gone; otherwise it would come back on the next open.
          try { await clearAutosave(key) } catch (e) {
            setResumeError(`Could not discard the saved book: ${errorText(e)}`)
            return
          }
          setResumeError(null)
          setInitial({ book: resume.draft, auto: true }); setResume(null)
        }} />
    )
  }

  if (initial && key && assets) {
    return (
      <BookProvider key={key} initial={initial.book} folderKey={key}>
        <Workspace assets={assets} items={items} videos={videos} features={features.current} phase={phase === 'idle' ? 'scanning' : phase}
          autoPick={initial.auto} onChangeFolder={open} status={status} folder={folder} folderKey={key} />
      </BookProvider>
    )
  }

  return (
    <main style={{ padding: 24, maxWidth: 1126, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
      <h1>Travel Book</h1>
      <button type="button" onClick={open}>Open trip folder</button>
      {!hasFolderWriteAccess() && <p>This browser opens folders read-only; the book will be downloaded instead of saved into the folder.</p>}
      {error && <p role="alert">{error}</p>}
      {status}
    </main>
  )
}
