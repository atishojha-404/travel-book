// Open a trip folder, stream its thumbnails, then the screens: Pick -> Crew <-> Edit (Workspace).
// Reopening a folder that has a saved book (travelbook.json and/or the browser's autosave) offers to continue
// it (the newer copy by default) or start fresh. Photos that were renamed or moved are relinked on open.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, FileUp, FolderOpen, Images, Printer, ShieldCheck, Users } from 'lucide-react'
import { cleanBackup, digest, lastCopy, type Backup, type LastCopy } from '../core/backup'
import type { MediaItem } from '../core/media'
import { newBook, type Book } from '../core/model'
import { doneSummary, throttled, type OpenProgress } from '../core/progress'
import type { Features } from '../core/score'
import { relink, sharesPhotos, startChoice, withPhotos, type Candidate } from '../core/serialize'
import { hasFolderWriteAccess, pickFolder, pickFolderReadOnly, type TripFolder } from '../platform/folder'
import { askToKeepStorage } from '../platform/keepStorage'
import { readFolderProject, readProjectText, restoreStickers, saveProject, SaveCancelled, type FolderProject } from '../platform/project'
import { errorText, scanFolder, type ScanFailure, type ScanResult } from '../platform/scan'
import { cacheThumb, clearAutosave, clearFolderAutosaves, dropLegacyThumbs, findAutosave, getThumb, thumbKey } from '../platform/store'
import { ThumbnailQueue, type Thumb } from '../platform/thumbs'
import { addVersion, type NewVersion } from '../platform/versions'
import { createAssetSource } from './assets'
import { ChangeFolderDialog, OPEN_FOLDER, OPEN_READ_ONLY } from './ChangeFolderDialog'
import { ConfirmDialog } from './ConfirmDialog'
import type { RelinkInfo } from './RelinkSummary'
import { ResumePrompt } from './ResumePrompt'
import { CreditsLink } from './CreditsLink'
import { Button, Callout, Card } from './kit'
import { OpeningView } from './OpeningView'
import { ProgressPill } from './ProgressPill'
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
  /** What was remembered with that autosave about the book's copies. */
  backup: Backup
  /** The travelbook.json at hand. */
  fileCopy: LastCopy | null
  /** Damaged elements of travelbook.json that were left out. */
  skipped: string[]
}

const BAD_FILE_WARNING = 'The travelbook.json in this folder could not be opened. Saving replaces it with this book.'
const FILE_EXISTS_WARNING = 'This folder already has a travelbook.json. Saving replaces it with this new book.'

/**
 * Start fresh: the autosave about to be discarded is kept as an earlier version first (a failure there does not
 * stop starting fresh), then `discard` clears it. A travelbook.json is left in the folder, so it needs no version.
 */
export async function keepThenDiscard(
  choice: { primary: Candidate; alternate: Candidate | null } | null, folderKey: string, discard: () => Promise<void>,
  add: (v: NewVersion) => Promise<unknown> = addVersion,
): Promise<void> {
  const c = [choice?.primary, choice?.alternate].find((x) => x?.source === 'autosave')
  if (c) {
    try { await add({ folderKey, reason: 'before-fresh', book: c.book }) } catch { /* starting fresh still goes ahead */ }
  }
  await discard()
}

const validTime = (iso: string | null): string | null => (iso && !Number.isNaN(Date.parse(iso)) ? iso : null)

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
  // Listing and reading progress, while the scan runs; the thumbnail phase is derived from thumbCount below.
  const [scanProgress, setScanProgress] = useState<OpenProgress | null>(null)
  const [thumbsStartedAt, setThumbsStartedAt] = useState(0)
  // A ticking clock for the time-left estimate, so it moves on even while the counts pause.
  const [now, setNow] = useState(() => Date.now())
  const [key, setKey] = useState<string | null>(null)
  const [resume, setResume] = useState<Resume | null>(null)
  const [initial, setInitial] = useState<{ book: Book; auto: boolean; savedProject: Book | null; backup?: Backup; continued?: boolean } | null>(null)
  const [relinkInfo, setRelinkInfo] = useState<RelinkInfo | null>(null)
  // A travelbook.json picked by hand (read-only browsers cannot find one that is not inside the folder).
  const [chosen, setChosen] = useState<{ name: string; text: string } | null>(null)
  // Reading it takes a moment: only the last file chosen counts, and none once it was forgotten.
  const choosing = useRef(0)
  function forgetChosen() { choosing.current++; setChosen(null) }
  async function choose(file: File | undefined) {
    const turn = ++choosing.current
    const next = file ? { name: file.name, text: await file.text() } : null
    if (choosing.current === turn) setChosen(next)
  }
  // Set while saving would replace a travelbook.json the user has not seen or chosen: asked once before the first save.
  const overwriteWarning = useRef<string | null>(null)
  const [ask, setAsk] = useState<{ message: string; answer(ok: boolean): void } | null>(null)
  // The Change folder question, open over the workspace; `changeFrom` gets the focus back.
  const [changing, setChanging] = useState(false)
  const changeFrom = useRef<HTMLElement | null>(null)
  const queue = useRef<ThumbnailQueue | null>(null)
  const run = useRef(0)
  const counted = useRef(0)
  const thumbSink = useRef<{ push(n: number): void; flush(): void } | null>(null)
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

  // Thumbnails stream in by the hundred; the counter re-renders at most once per 100 ms.
  function thumbDone(t: Thumb) {
    features.current.set(t.id, t.features)
    counted.current++
    thumbSink.current?.push(counted.current)
  }

  async function open(readOnly = false) {
    setError(null)
    let f: TripFolder
    try { f = await (readOnly ? pickFolderReadOnly() : pickFolder()) } catch (e) {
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
    setChanging(false)
    overwriteWarning.current = null
    const pickedFile = chosen
    forgetChosen()
    counted.current = 0
    // Progress updates are throttled; a value still pending from an older open is dropped.
    const thumbs = (thumbSink.current = throttled<number>((n) => { if (live()) setThumbCount(n) }, 100))
    const scanSink = throttled<OpenProgress>((p) => { if (live()) setScanProgress(p) }, 100)
    let last: OpenProgress = { phase: 'listing', done: 0, total: null, phaseStartedAt: Date.now(), failures: 0 }
    setScanProgress(last); setNow(Date.now())
    const onProgress = (ph: 'listing' | 'reading', done: number, total: number | null) => {
      if (ph !== last.phase) scanSink.flush() // the phase that ended shows its final count
      last = { phase: ph, done, total, phaseStartedAt: ph === last.phase ? last.phaseStartedAt : Date.now(), failures: 0 }
      scanSink.push(last)
      if (total !== null && done >= total) scanSink.flush()
    }
    ready.current = new Map(); features.current = new Map(); thumbKeys.current = new Map()

    let scan: ScanResult
    try { scan = await scanFolder(f, undefined, onProgress) } catch (e) {
      scanSink.flush()
      if (live()) { setError(`Could not read the folder: ${errorText(e)}`); setPhase('done') }
      return
    }
    scanSink.flush()
    if (!live()) return
    setThumbsStartedAt(Date.now())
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
      autosaveKey: saved?.key ?? null, backup: cleanBackup(saved?.backup),
      fileCopy: project.kind === 'ok' ? { at: validTime(project.project.savedAt), key: digest(project.project.book), by: 'file' } : null,
      skipped: project.kind === 'ok' ? project.project.skipped : [] })

    await Promise.all(jobs)
    thumbs.flush()
    if (live()) setPhase('done')
  }

  /** Change folder asks how to open the new one where there is a choice; the open book stays until a folder is picked. */
  function changeFolder() {
    if (!hasFolderWriteAccess()) { void open(); return }
    changeFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setError(null)
    forgetChosen()
    setChanging(true)
  }

  /** Continue with a saved copy: its photos are relinked to what is in the folder now. */
  async function begin(c: Candidate, r: Resume) {
    void askToKeepStorage() // in the click
    const linked = relink(c.book, items)
    setRelinkInfo({ relinked: linked.relinked, missing: linked.missing, ambiguous: linked.ambiguous, changed: linked.changed, skipped: c.source === 'file' ? r.skipped : [] })
    if (key) await restoreStickers(key, r.stickerData).catch(() => {})
    if (r.file === 'bad') overwriteWarning.current = BAD_FILE_WARNING
    // Photos added to the folder since are recorded in the book too (part of opening it, not an undo step).
    const copy = lastCopy(c.source, r.backup, r.fileCopy)
    const { closedKey } = r.backup
    // Where Save downloads, the browser's copy can be the very book that was downloaded last.
    const asCopied = c.source === 'file' || (!folder?.canWrite && copy?.key === digest(c.book))
    setInitial({ book: withPhotos(linked.book, items), auto: false, savedProject: asCopied ? c.book : null,
      backup: { ...(copy ? { copy } : {}), ...(closedKey ? { closedKey } : {}) }, continued: c.source === 'autosave' })
    setResume(null)
  }

  // The opening view replaces the start card until the resume prompt or the workspace is ready to show.
  const opening = !!folder && !resume && !initial && (phase === 'scanning' || phase === 'thumbnails')
  useEffect(() => {
    if (!opening) return
    setNow(Date.now())
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [opening])

  const progress: OpenProgress | null = phase === 'scanning' && scanProgress ? { ...scanProgress, failures: failures.length }
    : phase === 'thumbnails' ? { phase: 'thumbnails', done: thumbCount, total: items.length, phaseStartedAt: thumbsStartedAt, failures: failures.length }
      : null
  const failureList = failures.length > 0 && (
    <ul className="tb-failures__list">
      {failures.map((f) => <li key={f.id} data-testid="thumb-error" data-kind={f.kind}>{f.id}: {f.error}</li>)}
    </ul>
  )
  // The one status element: the opening view, then the compact pill while thumbnails are made, then
  // a check icon and the failures (if any). Its text is screen-reader only: "N files read" when done, "N / M thumbnails"
  // while loading (a progress view shows the same numbers).
  const status = folder && (
    <div data-testid="status" data-phase={phase} className="tb-status">
      {phase === 'done'
        ? (
          // Quiet when all is well: just a check; the words are for screen readers.
          <span className="tb-status__summary">
            {!error && !failures.length && <Check className="tb-icon" aria-hidden="true" />}
            <span className="tb-sr-only">{doneSummary(items.length, failures.length)}</span>
          </span>
        )
        : (
          <span className="tb-sr-only">
            {folder.name}: {thumbCount} / {items.length} thumbnails{failures.length ? `, ${failures.length} failed` : ''}
            {phase === 'scanning' ? ' (reading photo info…)' : ''}
          </span>
        )}
      {opening && progress
        ? <OpeningView folderName={folder.name} progress={progress} now={Math.max(now, progress.phaseStartedAt)} failures={failureList} />
        : <>
          {phase === 'thumbnails' && progress && <ProgressPill progress={progress} />}
          {failureList && (
            <details className="tb-failures">
              <summary>{failures.length} {failures.length === 1 ? 'file' : 'files'} could not be read</summary>
              {failureList}
            </details>
          )}
        </>}
    </div>
  )

  if (resume && folder && key) {
    const { choice } = resume
    return (
      <ResumePrompt tripName={folder.name} status={status} source={choice?.primary.source} savedAt={choice?.primary.savedAt} problem={resume.problem}
        onContinue={choice ? () => begin(choice.primary, resume) : undefined}
        alternate={choice?.alternate ? { source: choice.alternate.source, savedAt: choice.alternate.savedAt, onChoose: () => begin(choice.alternate!, resume) } : null}
        error={resumeError}
        onStartFresh={async () => {
          // Only start fresh once the saved autosave is really gone; otherwise it would come back on the next open.
          try {
            await keepThenDiscard(choice, key, async () => {
              await clearFolderAutosaves(folder.name, key, (b) => sharesPhotos(b, items))
              if (resume.autosaveKey && resume.autosaveKey !== key) await clearAutosave(resume.autosaveKey)
            })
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

  const chooser = (
      <div className="tb-row tb-start__callout-row">
        <label className="tb-btn tb-btn--secondary tb-btn--sm tb-filebtn">
          <FileUp className="tb-icon" aria-hidden="true" />
          {chosen ? 'Choose another file' : 'Choose travelbook.json'}
          <input type="file" accept=".json,application/json" data-testid="project-input" className="tb-filebtn__input"
            onChange={(e) => void choose(e.target.files?.[0])} />
        </label>
        {chosen && <span className="tb-filebtn__name">Using {chosen.name}.</span>}
      </div>
  )

  if (initial && key && assets) {
    return (
      <>
      <BookProvider key={key} initial={initial.book} folderKey={key} persist={persist} savedProject={initial.savedProject} backup={initial.backup}>
        <Workspace assets={assets} items={items} videos={videos} features={features.current} phase={phase === 'idle' ? 'scanning' : phase}
          autoPick={initial.auto} onChangeFolder={changeFolder} status={status} folder={folder} folderKey={key} continued={initial.continued} relink={relinkInfo} />
      </BookProvider>
      {changing && (
        <ChangeFolderDialog error={error} onOpen={(readOnly) => open(readOnly)} returnFocusTo={changeFrom} chooser={chooser}
          onClose={() => { setChanging(false); setError(null); forgetChosen() }} />
      )}
      {ask && (
        <ConfirmDialog title="Replace travelbook.json?" confirmLabel="Replace travelbook.json"
          message={ask.message} onCancel={() => { ask.answer(false); setAsk(null) }} onConfirm={() => { ask.answer(true); setAsk(null) }} />
      )}
      </>
    )
  }

  return (
    <main className="tb-start">
      {opening ? status : (
        <Card className="tb-start__card">
          <h1 className="tb-wordmark tb-start__wordmark">Travel Book</h1>
          <p className="tb-start__tagline">Turn a trip folder into a printable diary book</p>
          <Button variant="primary" size="lg" icon={<FolderOpen />} onClick={() => open()} className="tb-start__open">{OPEN_FOLDER}</Button>
          {hasFolderWriteAccess() && (
            <Button variant="ghost" size="sm" className="tb-start__readonly" onClick={() => open(true)}>{OPEN_READ_ONLY}</Button>
          )}
          {hasFolderWriteAccess() && chooser}
          <ol className="tb-start__steps">
            <li><span className="tb-start__step-icon" aria-hidden="true"><Images /></span>Pick the best photos</li>
            <li><span className="tb-start__step-icon" aria-hidden="true"><Users /></span>Add your crew</li>
            <li><span className="tb-start__step-icon" aria-hidden="true"><Printer /></span>Print the book</li>
          </ol>
          <p className="tb-start__privacy"><ShieldCheck className="tb-icon" aria-hidden="true" /> Your photos never leave this computer.</p>
          {!hasFolderWriteAccess() && (
            <Callout tone="info">
              <p>This browser opens folders read-only; the book will be downloaded instead of saved into the folder.</p>
              <p className="tb-start__choose">Continuing a book you downloaded earlier? Choose its travelbook.json before opening the folder.</p>
              {chooser}
            </Callout>
          )}
          {error && <Callout tone="error">{error}</Callout>}
          {folder && status}
        </Card>
      )}
      <footer className="tb-start__footer"><CreditsLink /></footer>
    </main>
  )
}
