// Open a trip folder, stream its thumbnails, then the screens: Pick -> Crew <-> Edit (Workspace).
// Reopening a folder that has a saved book (travelbook.json and/or the browser's autosave) offers to continue
// it (the newer copy by default) or start fresh. Photos that were renamed or moved are relinked on open.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MediaItem } from '../core/media'
import { newBook, type Book } from '../core/model'
import type { Features } from '../core/score'
import { relink, sharesPhotos, startChoice, withPhotos, type Candidate } from '../core/serialize'
import { hasFolderWriteAccess, pickFolder, type TripFolder } from '../platform/folder'
import { readFolderProject, readProjectText, restoreStickers, saveProject, SaveCancelled, type FolderProject } from '../platform/project'
import { errorText, scanFolder, type ScanFailure, type ScanResult } from '../platform/scan'
import { cacheThumb, clearAutosave, clearFolderAutosaves, dropLegacyThumbs, findAutosave, getThumb, thumbKey } from '../platform/store'
import { ThumbnailQueue, type Thumb } from '../platform/thumbs'
import { createAssetSource } from './assets'
import { ConfirmDialog } from './ConfirmDialog'
import type { RelinkInfo } from './RelinkSummary'
import { ResumePrompt } from './ResumePrompt'
import { CreditsLink } from './CreditsLink'
import { BookProvider } from './useBook'
import { Workspace } from './Workspace'

type Phase = 'idle' | 'scanning' | 'thumbnails' | 'done'

interface Resume {
  choice: { primary: Candidate; alternate: Candidate | null } | null
  /** Why travelbook.json could not be opened, if it could not. */
  problem: string | null
  draft: Book
  file: FolderProject['kind']
  /** Stickers embedded in the project file; stored only once the user continues with a project. */
  stickerData: Record<string, string>
  /** Where the offered autosave is stored: this folder's key, or an older key of the same folder. */
  autosaveKey: string | null
  /** Damaged elements of travelbook.json that were left out. */
  skipped: string[]
}

const BAD_FILE_WARNING = 'The travelbook.json in this folder could not be opened. Saving replaces it with this book.'
const FILE_EXISTS_WARNING = 'This folder already has a travelbook.json. Saving replaces it with this new book.'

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
  const [resume, setResume] = useState<Resume | null>(null)
  const [initial, setInitial] = useState<{ book: Book; auto: boolean; savedProject: Book | null } | null>(null)
  const [relinkInfo, setRelinkInfo] = useState<RelinkInfo | null>(null)
  // A travelbook.json picked by hand (read-only browsers cannot find one that is not inside the folder).
  const [chosen, setChosen] = useState<{ name: string; text: string } | null>(null)
  // Set while saving would replace a travelbook.json the user has not seen or chosen: asked once before the first save.
  const overwriteWarning = useRef<string | null>(null)
  const [ask, setAsk] = useState<{ message: string; answer(ok: boolean): void } | null>(null)
  const queue = useRef<ThumbnailQueue | null>(null)
  const run = useRef(0)
  const counted = useRef(0)
  const flushScheduled = useRef(false)
  // Per photo: settles once its thumbnail is cached, so screens can wait for it.
  const ready = useRef(new Map<string, Promise<unknown>>())
  const features = useRef(new Map<string, Features>())
  // Per photo id: its thumbnail cache key (folder name, path, size).
  const thumbKeys = useRef(new Map<string, string>())

  const assets = useMemo(() => (folder && key
    ? createAssetSource({ folder, folderKey: key, thumbKey: (id) => thumbKeys.current.get(id) ?? null, thumbReady: (id) => ready.current.get(id) })
    : null), [folder, key])

  useEffect(() => () => { run.current++; queue.current?.dispose() }, [])

  const persist = useCallback(async (book: Book) => {
    const warning = overwriteWarning.current
    if (warning && folder?.canWrite) {
      const ok = await new Promise<boolean>((answer) => setAsk({ message: warning, answer }))
      if (!ok) throw new SaveCancelled()
    }
    const where = await saveProject(book, folder, key ?? '')
    overwriteWarning.current = null
    return where
  }, [folder, key])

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
    setKey(null); setResume(null); setInitial(null); setResumeError(null); setRelinkInfo(null)
    overwriteWarning.current = null
    const pickedFile = chosen
    setChosen(null)
    counted.current = 0
    ready.current = new Map(); features.current = new Map(); thumbKeys.current = new Map()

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
    for (const item of scan.items) thumbKeys.current.set(item.id, thumbKey(f.name, item))
    void dropLegacyThumbs(f.name).catch(() => {})

    const jobs = scan.items.map(async (item) => {
      const tk = thumbKeys.current.get(item.id)!
      try {
        let t = await getThumb(tk).catch(() => null)
        if (!t) {
          t = await q.enqueue(item, () => scan.files.get(item.id)!.file())
          await cacheThumb(tk, t).catch(() => {})
        }
        if (live()) thumbDone(t)
      } catch (err) {
        if (live()) setFailures((fs) => [...fs, { id: item.id, kind: item.kind, error: errorText(err) }])
      }
    })
    scan.items.forEach((item, i) => ready.current.set(item.id, jobs[i]))

    const draft = draftBook(f.name, scan.items)
    const project: FolderProject = pickedFile
      ? readProjectText(pickedFile.text)
      : await readFolderProject(f).catch((e): FolderProject => ({ kind: 'bad', message: `It could not be read (${errorText(e)}).` }))
    // Photos added or removed since change the folder key: the autosave of the same folder is still offered.
    const saved = await findAutosave(f.name, scan.key, (b) => sharesPhotos(b, scan.items)).catch(() => null)
    if (!live()) return
    const choice = startChoice(project.kind === 'ok' ? project.project : null, saved)
    const problem = project.kind === 'bad' ? project.message : null
    if (!choice && !problem) setInitial({ book: draft, auto: true, savedProject: null })
    else setResume({ choice, problem, draft, file: project.kind, stickerData: project.kind === 'ok' ? project.project.userStickerData : {},
      autosaveKey: saved?.key ?? null, skipped: project.kind === 'ok' ? project.project.skipped : [] })

    await Promise.all(jobs)
    if (live()) setPhase('done')
  }

  /** Continue with a saved copy: its photos are relinked to what is in the folder now. */
  async function begin(c: Candidate, r: Resume) {
    const linked = relink(c.book, items)
    setRelinkInfo({ relinked: linked.relinked, missing: linked.missing, ambiguous: linked.ambiguous, changed: linked.changed, skipped: c.source === 'file' ? r.skipped : [] })
    if (key) await restoreStickers(key, r.stickerData).catch(() => {})
    if (r.file === 'bad') overwriteWarning.current = BAD_FILE_WARNING
    // Photos added to the folder since are recorded in the book too (part of opening it, not an undo step).
    setInitial({ book: withPhotos(linked.book, items), auto: false, savedProject: c.source === 'file' ? c.book : null })
    setResume(null)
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
    const { choice } = resume
    return (
      <ResumePrompt tripName={folder.name} source={choice?.primary.source} savedAt={choice?.primary.savedAt} problem={resume.problem}
        onContinue={choice ? () => begin(choice.primary, resume) : undefined}
        alternate={choice?.alternate ? { source: choice.alternate.source, savedAt: choice.alternate.savedAt, onChoose: () => begin(choice.alternate!, resume) } : null}
        error={resumeError}
        onStartFresh={async () => {
          // Only start fresh once the saved autosave is really gone; otherwise it would come back on the next open.
          try {
            await clearFolderAutosaves(folder.name, key, (b) => sharesPhotos(b, items))
            if (resume.autosaveKey && resume.autosaveKey !== key) await clearAutosave(resume.autosaveKey)
          } catch (e) {
            setResumeError(`Could not discard the saved book: ${errorText(e)}`)
            return
          }
          setResumeError(null)
          if (resume.file === 'bad') overwriteWarning.current = BAD_FILE_WARNING
          else if (resume.file === 'ok') overwriteWarning.current = FILE_EXISTS_WARNING
          setRelinkInfo(null)
          setInitial({ book: resume.draft, auto: true, savedProject: null }); setResume(null)
        }} />
    )
  }

  if (initial && key && assets) {
    return (
      <>
      <BookProvider key={key} initial={initial.book} folderKey={key} persist={persist} savedProject={initial.savedProject}>
        <Workspace assets={assets} items={items} videos={videos} features={features.current} phase={phase === 'idle' ? 'scanning' : phase}
          autoPick={initial.auto} onChangeFolder={open} status={status} folder={folder} folderKey={key} relink={relinkInfo} />
      </BookProvider>
      {ask && (
        <ConfirmDialog title="Replace travelbook.json?" confirmLabel="Replace travelbook.json"
          message={ask.message} onCancel={() => { ask.answer(false); setAsk(null) }} onConfirm={() => { ask.answer(true); setAsk(null) }} />
      )}
      </>
    )
  }

  return (
    <main style={{ padding: 24, maxWidth: 1126, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
      <h1>Travel Book</h1>
      <button type="button" onClick={open}>Open trip folder</button> <CreditsLink />
      {!hasFolderWriteAccess() && (
        <>
          <p>This browser opens folders read-only; the book will be downloaded instead of saved into the folder.</p>
          <p>
            <label>Continuing a book you downloaded earlier? Choose its travelbook.json before opening the folder:{' '}
              <input type="file" accept=".json,application/json" data-testid="project-input"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  setChosen(file ? { name: file.name, text: await file.text() } : null)
                }} />
            </label>
            {chosen && <> Using {chosen.name}.</>}
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {status}
    </main>
  )
}
