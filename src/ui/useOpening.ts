// Opening a trip: its photos are listed and read, thumbnails stream in, and then comes its book, or the question which
// saved copy (travelbook.json and/or the browser's draft) to continue. Photos renamed or moved since are relinked.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cleanBackup, digest, lastCopy, type Backup, type LastCopy } from '../core/backup'
import type { MediaItem } from '../core/media'
import { newBook, type Book } from '../core/model'
import { throttled, type OpenProgress } from '../core/progress'
import type { Features } from '../core/score'
import { relink, sharesPhotos, startChoice, withPhotos, type Candidate } from '../core/serialize'
import { isBelow, moveNames, namesWithPhotos } from '../core/whose'
import { copyPhotos, type CopyResult } from '../platform/copyPhotos'
import type { TripFile, TripFolder } from '../platform/folder'
import type { Incoming } from '../platform/incoming'
import { askToKeepStorage } from '../platform/keepStorage'
import { missingPart } from '../platform/missingPart'
import { readFolderProject, readProjectText, restoreStickers, saveProject, SaveCancelled, type FolderProject } from '../platform/project'
import { errorText, scanFolder, type ScanFailure, type ScanPhase, type ScanResult } from '../platform/scan'
import { cacheThumb, clearAutosave, clearFolderAutosaves, dropLegacyThumbs, findAutosave, getThumb, loadAutosave, thumbKey, type FoundAutosave } from '../platform/store'
import { ThumbnailQueue, type Thumb } from '../platform/thumbs'
import { getTrip } from '../platform/trips'
import { isGone } from '../platform/tripGone'
import { addVersion, type NewVersion } from '../platform/versions'
import { createAssetSource } from './assets'
import type { RelinkInfo } from './RelinkSummary'

export type Phase = 'idle' | 'scanning' | 'thumbnails' | 'done'

export interface Resume {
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
  /** That travelbook.json was chosen by hand: it is not found again by opening the folder. */
  byHand?: boolean
}

const BAD_FILE_WARNING = 'The travelbook.json in this folder could not be opened. Saving replaces it with this book.'
const FILE_EXISTS_WARNING = 'This folder already has a travelbook.json. Saving replaces it with this new book.'

export const ONLY_ZIPS = 'This folder has no photos, only zip files. If they are from Google Photos, press "Photos in Google Photos?" and choose them there. Or unpack them, and open the folder again.'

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

/** The draft of a trip kept in the browser, the only copy of its book. Safari can lose touch with its storage for a moment: asked a few times. */
async function ownDraft(key: string): Promise<FoundAutosave | null> {
  for (let left = 3; ; left--) {
    try {
      const a = await loadAutosave(key)
      return a && { key, ...a }
    } catch (e) {
      if (!left) throw e
      await new Promise((r) => setTimeout(r, 150))
    }
  }
}

const validTime = (iso: string | null): string | null => (iso && !Number.isNaN(Date.parse(iso)) ? iso : null)

const draftBook = (name: string, items: MediaItem[]): Book => ({
  ...newBook(name, ''),
  photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: i.size, takenAt: i.takenAt })),
})

export function useOpening() {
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
  const [initial, setInitial] = useState<{ book: Book; auto: boolean; savedProject: Book | null; backup?: Backup; continued?: boolean; byHand?: boolean } | null>(null)
  const [relinkInfo, setRelinkInfo] = useState<RelinkInfo | null>(null)
  // Set while saving would replace a travelbook.json the user has not seen or chosen: asked once before the first save.
  const overwriteWarning = useRef<string | null>(null)
  const [ask, setAsk] = useState<{ message: string; answer(ok: boolean): void } | null>(null)
  const queue = useRef<ThumbnailQueue | null>(null)
  const run = useRef(0)
  const counted = useRef(0)
  const thumbSink = useRef<{ push(n: number): void; flush(): void } | null>(null)
  // Per photo: settles once its thumbnail is cached, so screens can wait for it.
  const ready = useRef(new Map<string, Promise<unknown>>())
  const features = useRef(new Map<string, Features>())
  // Per photo id: its thumbnail cache key (folder name, path, size).
  const thumbKeys = useRef(new Map<string, string>())
  // Per photo id: where to read it from again, for a larger picture of it.
  const sources = useRef(new Map<string, { item: MediaItem; file: TripFile }>())
  // Photos with nothing in them, told of once it is known that the book has them.
  const empty = useRef<ScanFailure[]>([])

  const assets = useMemo(() => (folder && key
    ? createAssetSource({ folder, folderKey: key, thumbKey: (id) => thumbKeys.current.get(id) ?? null, thumbReady: (id) => ready.current.get(id), drawPhoto: async (id, edge) => {
      const s = sources.current.get(id)
      return s && queue.current ? queue.current.picture(s.item, () => s.file.file(), edge) : null
    } })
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

  /** Reads a trip and makes its thumbnails; then its book, or the question which of its saved copies to continue. */
  async function openTrip(f: TripFolder, { pickedFile }: { /** The text of a travelbook.json chosen to go with it. */ pickedFile?: string } = {}) {
    setError(null)
    // Each open gets a token; results from an older open (still settling) are dropped.
    const token = ++run.current
    const live = () => run.current === token
    queue.current?.dispose()
    queue.current = new ThumbnailQueue()
    batches.current = 0
    setFolder(f); setItems([]); setVideos([]); setFailures([]); setPhase('scanning'); setThumbCount(0)
    setKey(null); setResume(null); setInitial(null); setResumeError(null); setRelinkInfo(null)
    overwriteWarning.current = null
    counted.current = 0
    // Progress updates are throttled; a value still pending from an older open is dropped.
    thumbSink.current = throttled<number>((n) => { if (live()) setThumbCount(n) }, 100)
    const scanSink = throttled<OpenProgress>((p) => { if (live()) setScanProgress(p) }, 100)
    let last: OpenProgress = { phase: 'listing', done: 0, total: null, phaseStartedAt: Date.now(), failures: 0 }
    setScanProgress(last); setNow(Date.now())
    const onProgress = (ph: ScanPhase, done: number, total: number | null) => {
      if (ph !== last.phase) scanSink.flush() // the phase that ended shows its final count
      last = { phase: ph, done, total, phaseStartedAt: ph === last.phase ? last.phaseStartedAt : Date.now(), failures: 0 }
      scanSink.push(last)
      if (total !== null && done >= total) scanSink.flush()
    }
    ready.current = new Map(); features.current = new Map(); thumbKeys.current = new Map(); sources.current = new Map()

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
    empty.current = scan.empty
    setKey(scan.key)
    setPhase('thumbnails')
    // Someone who downloaded an album may open the folder its zips are in.
    if (!scan.items.length && scan.zips && !f.device && pickedFile === undefined && !(await f.getFile('travelbook.json').catch(() => null))) {
      if (live()) { close(); setError(ONLY_ZIPS) }
      return
    }
    const jobs = makeThumbs(f, scan, live)
    if (!f.device) void dropLegacyThumbs(f.name).catch(() => {})

    const draft = draftBook(f.name, scan.items)
    const project: FolderProject = pickedFile !== undefined
      ? readProjectText(pickedFile)
      : await readFolderProject(f).catch((e): FolderProject => ({ kind: 'bad', message: `It could not be read (${errorText(e)}).` }))
    // Photos added or removed since change the folder key: the autosave of the same folder is still offered.
    let saved: FoundAutosave | null
    try {
      saved = f.device ? await ownDraft(scan.key) : await findAutosave(f.name, scan.key, (b) => sharesPhotos(b, scan.items)).catch(() => null)
    } catch {
      // Opened without it, a new book would be kept in its place.
      if (live()) { close(); setError(`The book of "${f.name}" could not be read just now, so it was not opened. Nothing is lost: try again in a moment.`) }
      return
    }
    if (f.device && await isGone(scan.key)) {
      if (live()) { close(); setError(`"${f.name}" was deleted in another tab or window.`) }
      return
    }
    if (!live()) return
    const choice = startChoice(project.kind === 'ok' ? project.project : null, saved)
    const problem = project.kind === 'bad' ? project.message : null
    if (!choice && !problem) setInitial({ book: draft, auto: true, savedProject: null })
    else {
      const r: Resume = { choice, problem, draft, file: project.kind, stickerData: project.kind === 'ok' ? project.project.userStickerData : {},
      autosaveKey: saved?.key ?? null, backup: cleanBackup(saved?.backup),
      fileCopy: project.kind === 'ok' ? { at: validTime(project.project.savedAt), key: digest(project.project.book), by: 'file' } : null,
      skipped: project.kind === 'ok' ? project.project.skipped : [], byHand: pickedFile !== undefined }
      // A trip kept in the browser has only its draft: there is nothing to ask.
      if (f.device && choice) await begin(choice.primary, r, { folder: f, key: scan.key, items: scan.items })
      else setResume(r)
    }

    await jobs
  }

  /** How many batches of thumbnails are being made: the trip's own, and one for each time photos are added to it. */
  const batches = useRef(0)
  /** Makes the thumbnails of what was just read; the phase is done once no batch is left. */
  async function makeThumbs(f: TripFolder, scan: ScanResult, live: () => boolean): Promise<void> {
    const q = queue.current!
    batches.current++
    for (const item of scan.items) {
      thumbKeys.current.set(item.id, thumbKey(f.key ?? f.name, item))
      sources.current.set(item.id, { item, file: scan.files.get(item.id)! })
    }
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
        const error = await missingPart(errorText(err), 'open the trip again') ?? errorText(err)
        if (live()) setFailures((fs) => [...fs, { id: item.id, kind: item.kind, error }])
      }
    })
    scan.items.forEach((item, i) => ready.current.set(item.id, jobs[i]))
    await Promise.all(jobs)
    if (!live()) return
    thumbSink.current?.flush()
    if (--batches.current === 0) setPhase('done')
  }

  /**
   * Copies more photos into the open trip, which has to be one kept in the browser, and reads them. The book learns of
   * them from `items` (see Workspace); nothing in it changes by itself.
   */
  async function addPhotos(files: readonly (File | Incoming)[], opts: Parameters<typeof copyPhotos>[2] = {}): Promise<CopyResult | null> {
    const f = folder, token = run.current, live = () => run.current === token
    const kept = f?.device ? await getTrip(f.device) : null
    if (!f || !kept) { if (key) void isGone(key); return null }
    const result = await copyPhotos(kept, files, opts).catch((e) => { if (key) void isGone(key); throw e })
    const added = new Set(result.added), read = new Set([...result.added, ...(result.told ?? []), ...(result.paired ?? [])])
    if (!live() || !read.size) return result
    const scan = await scanFolder({ ...f, async *list() { for await (const e of f.list()) if (read.has(e.relPath)) yield e } })
    if (!live()) return result
    // Those that were here and now have a date, a place or an edited copy take the place of what was read of them before.
    join(f, scan, (path) => read.has(path), (i) => added.has(i.id), live)
    return result
  }

  /** Puts what was read of a part of the open trip in the place of what was known of it, and makes thumbnails of the new photos. */
  function join(f: TripFolder, scan: ScanResult, isRead: (path: string) => boolean, isNew: (i: MediaItem) => boolean, live: () => boolean): number {
    setItems((all) => [...all.filter((i) => !isRead(i.id)), ...scan.items].sort((a, b) => a.relPath.localeCompare(b.relPath)))
    const fresh = scan.items.filter(isNew), again = new Set(scan.failures.map((x) => x.id))
    if (scan.failures.length) setFailures((all) => [...all.filter((x) => !again.has(x.id)), ...scan.failures])
    if (!fresh.length) return 0
    setThumbsStartedAt(Date.now())
    setPhase('thumbnails')
    void makeThumbs(f, { ...scan, items: fresh }, live)
    return fresh.length
  }

  /**
   * Reads a folder in the open trip, as `Ravi/`, after photos were copied into it: how many photos are below it, and how
   * many of them are new. Null when the trip was left meanwhile. `knows`: whether the book has a photo.
   */
  async function addFolder(path: string, knows: (id: string) => boolean): Promise<{ photos: number; fresh: number } | null> {
    const f = folder, token = run.current, live = () => run.current === token
    if (!f) return null
    const below = (p: string) => isBelow(p, path)
    const scan = await scanFolder({ ...f, async *list() { for await (const e of f.list()) if (below(e.relPath)) yield e } })
    if (!live()) return null
    scan.failures.push(...scan.empty.filter((x) => knows(x.id)))
    setVideos((all) => [...all.filter((v) => !below(v)), ...scan.videos].sort())
    // One that could not be read before may have been filled since.
    const read = new Set(scan.items.map((i) => i.id)), had = new Map(sources.current)
    setFailures((all) => all.filter((x) => !below(x.id) || had.has(x.id) || !read.has(x.id)))
    return { photos: scan.items.length, fresh: join(f, scan, below, (i) => had.get(i.id)?.item.size !== i.size, live) }
  }

  /** The trip that is open, as last shown. */
  const opened = { folder, key, items }

  /** Continue with a saved copy: its photos are relinked to what is in the folder now. */
  async function begin(c: Candidate, r: Resume, { folder, key, items }: { folder: TripFolder | null; key: string | null; items: MediaItem[] } = opened) {
    void askToKeepStorage() // in the click
    const linked = relink(c.book, items), named = moveNames(linked.book, linked.relinked, items)
    setRelinkInfo({ relinked: linked.relinked, missing: linked.missing, ambiguous: linked.ambiguous, changed: linked.changed, skipped: c.source === 'file' ? r.skipped : [], lost: named.lost })
    const has = new Set(named.book.photos.map((p) => p.id)), hollow = empty.current.filter((x) => has.has(x.id))
    if (hollow.length) setFailures((all) => [...all, ...hollow])
    if (key) await restoreStickers(key, r.stickerData).catch(() => {})
    if (r.file === 'bad') overwriteWarning.current = BAD_FILE_WARNING
    // Photos added to the folder since are recorded in the book too (part of opening it, not an undo step).
    const copy = lastCopy(c.source, r.backup, r.fileCopy)
    const { closedKey } = r.backup
    // Where Save downloads, the browser's copy can be the very book that was downloaded last.
    const asCopied = c.source === 'file' || (!folder?.canWrite && copy?.key === digest(c.book))
    setInitial({ book: withPhotos(named.book, items), auto: false, savedProject: asCopied ? c.book : null,
      backup: { ...(copy ? { copy } : {}), ...(closedKey ? { closedKey } : {}) }, continued: c.source === 'autosave', byHand: c.source === 'file' && !!r.byHand })
    setResume(null)
  }

  /** Starts a new book in place of the saved ones offered. */
  async function startFresh(r: Resume) {
    if (!folder || !key) return
    // Only start fresh once the saved autosave is really gone; otherwise it would come back on the next open.
    try {
      await keepThenDiscard(r.choice, key, async () => {
        await clearFolderAutosaves(folder.name, key, (b) => sharesPhotos(b, items))
        if (r.autosaveKey && r.autosaveKey !== key) await clearAutosave(r.autosaveKey)
      })
    } catch (e) {
      setResumeError(`Could not discard the saved book: ${errorText(e)}`)
      return
    }
    setResumeError(null)
    if (r.file === 'bad') overwriteWarning.current = BAD_FILE_WARNING
    else if (r.file === 'ok') overwriteWarning.current = FILE_EXISTS_WARNING
    setRelinkInfo(null)
    const folders = namesWithPhotos(r.choice?.primary.book.folders, items)
    setInitial({ book: folders.length ? { ...r.draft, folders } : r.draft, auto: true, savedProject: null }); setResume(null)
  }

  /** Leaves the trip for the start screen. Its book keeps itself as it goes (see BookProvider). */
  function close() {
    run.current++
    queue.current?.dispose()
    setFolder(null); setItems([]); setVideos([]); setFailures([]); setPhase('idle'); setError(null); setKey(null)
    setResume(null); setInitial(null); setResumeError(null); setRelinkInfo(null)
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

  return {
    folder, items, videos, failures, phase, error, setError, resume, resumeError, initial, relinkInfo, key, assets, features: features.current,
    thumbCount, now, opening, progress, ask, setAsk, persist, openTrip, begin, startFresh, close, addPhotos, addFolder,
  }
}
