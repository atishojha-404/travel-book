// The open book as React state: a History (undo/redo) behind a context, autosaved to IndexedDB
// 1 s after the last edit. Earlier versions are kept before big changes (keepVersion) and every 10 minutes of editing.
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { digest, type Backup } from '../core/backup'
import type { Book } from '../core/model'
import { History, type ApplyOptions, type Op } from '../core/ops'
import { bookKey, sharesPhotos } from '../core/serialize'
import { autosave, firstAutosave } from '../platform/store'
import { undoWaiting } from './waitingLetters'
import { addVersion, folderNameOf, listVersions, sameTrip, type AddResult as KeepResult, type NewVersion, type VersionReason } from '../platform/versions'

export const AUTOSAVE_DELAY_MS = 1000
/** An automatic version is kept at an autosave at least this long after the newest version. */
export const AUTO_VERSION_MS = 10 * 60 * 1000

type Newest = { at: number; json: string } | null

/** The newest stored version of this trip (another trip may be in a folder of the same name). */
export const newestStored = async (folderKey: string, book: Book): Promise<Newest> => {
  const trip = { folderKey, photos: book.photos }
  const v = (await listVersions(folderNameOf(folderKey), (b, v) => sameTrip({ folderKey: v.folderKey, photos: b.photos }, trip)))[0]
  return v ? { at: Date.parse(v.savedAt), json: bookKey(v.book) } : null
}

export type SaveState = 'saved' | 'pending' | 'saving' | 'error'
/** What saving travelbook.json reports: where it went, and optionally the sticker paths it used. */
export type PersistResult = 'folder' | 'download' | { target: 'folder' | 'download'; userStickers?: Book['userStickers']; versionWarning?: string }
/** State of travelbook.json (as opposed to the IndexedDB autosave). */
export type ProjectState = 'saved' | 'unsaved' | 'saving' | 'error'

export interface BookApi {
  book: Book
  /** Which book this one was made from, the opened one (0) or one restored since; Undo and Redo bring it back too. */
  origin: number
  apply(op: Op, opts?: ApplyOptions): void
  /**
   * Applies `fn` to the book and every undo/redo snapshot without an undo step, for facts found out rather than
   * edits (photo place names). A book that was saved stays saved.
   */
  rewriteQuiet(fn: Op): void
  /**
   * The same for a setting that undo leaves alone (how many photos are wanted): no undo step either, but it is a change
   * to the book, which is then autosaved and not yet saved.
   */
  applyThroughout(fn: (b: Book, origin: number) => Book): void
  undo(): void
  redo(): void
  /** How many of the next undos take back just a choice made with `ApplyOptions.visit`. */
  undoable(visit: object): number
  canUndo: boolean
  canRedo: boolean
  saveState: SaveState
  /** Keeps the draft now rather than in a moment; whether the browser has it. */
  keepDraft(): Promise<boolean>
  /**
   * Resolves once the browser has the book as it then is, and all earlier versions; false when it can't keep the book.
   * A book not changed since it was opened is not written, as another window may have kept a newer one meanwhile; but
   * one from a file chosen by hand (`byHand`) becomes the draft where there is none, being nowhere else to be found.
   */
  settle(): Promise<boolean>
  /** Whether the book on screen is what travelbook.json holds (written to the folder or downloaded). */
  projectState: ProjectState
  projectError: string | null
  /** Set when the save went through but the previous copy could not be kept; cleared by the next save. */
  projectWarning: string | null
  /** Where the last save went; null before the first save in this session. */
  projectTarget: 'folder' | 'download' | null
  /** What is known of the book's copies outside the browser, where saving is a download. */
  backup: Backup
  /** Remembers that the reminder to download was closed for the book as it is now. */
  closeReminder(): void
  /** False when the provider was given no way to save the project. */
  canSaveProject: boolean
  saveProject(): Promise<void>
  /**
   * Keeps the book as it is now as an earlier version. Calls are stored one after another, in call order; never
   * rejects (a failure resolves not stored). Call it right before the change, without awaiting. With `throttleMs`,
   * a call within that long of the last call of the same reason that was let through keeps nothing.
   */
  keepVersion(reason: VersionReason, label?: string, opts?: { throttleMs?: number }): Promise<KeepResult>
  /** The last earlier version could not be kept because the browser's storage is full; false once one is stored. */
  versionsFull: boolean
}

const BookContext = createContext<BookApi | null>(null)

export function useBook(): BookApi {
  const api = useContext(BookContext)
  if (!api) throw new Error('useBook() must be used inside <BookProvider>')
  return api
}

interface Props {
  initial: Book
  folderKey: string
  save?: (folderKey: string, book: Book, backup?: Backup) => Promise<void>
  /** The book comes from a travelbook.json chosen by hand, which the app cannot find again. */
  byHand?: boolean
  /** Keeps the book as the draft where there is none. */
  saveFirst?: (folderKey: string, book: Book, backup?: Backup) => Promise<void>
  /** What was remembered with the autosave. */
  backup?: Backup
  /** Writes or downloads travelbook.json; reports where it went. */
  persist?: (book: Book) => Promise<PersistResult>
  /** The book that travelbook.json already holds (the one it was opened from), if any. */
  savedProject?: Book | null
  /** Stores an earlier version. */
  keep?: (v: NewVersion) => Promise<KeepResult>
  /** When the newest stored version of this trip was kept, and its book's canonical text (bookKey); null when there is none. */
  newestVersionAt?: () => Promise<Newest>
  children?: ReactNode
}

const saveWhereNone = (k: string, b: Book, backup?: Backup) => firstAutosave(folderNameOf(k), k, b, (other) => sharesPhotos(other, b.photos), backup)

export function BookProvider({ initial, folderKey, save = autosave, byHand = false, saveFirst = saveWhereNone, persist, savedProject = null, backup: givenBackup, keep = addVersion, newestVersionAt, children }: Props) {
  const history = useRef<History | null>(null)
  history.current ??= new History(initial)
  const [, setTick] = useState(0)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const h = history.current
  const book = h.current

  const [projectError, setProjectError] = useState<string | null>(null)
  // A failed save is old news once the book changes again.
  const bump = useCallback(() => { setTick((t) => t + 1); setProjectError(null) }, [])
  const apply = useCallback((op: Op, opts?: ApplyOptions) => { h.apply(op, opts); bump() }, [h, bump])
  const undo = useCallback(() => { if (!undoWaiting(h.current, h.before) && h.undo()) bump() }, [h, bump])
  const redo = useCallback(() => { if (h.redo()) bump() }, [h, bump])
  const undoable = useCallback((visit: object) => h.undoable(visit), [h])

  // Earlier versions: one write at a time, in call order. `newest` is undefined until the stored newest is known,
  // and no automatic version is kept before then (so opening never writes one).
  const keepRef = useRef(keep)
  keepRef.current = keep
  const [versionsFull, setVersionsFull] = useState(false)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const newest = useRef<Newest | undefined>(undefined)
  // An automatic version that was not stored (a broken store, or nothing new) is not tried again for 10 minutes.
  const autoPausedUntil = useRef(-Infinity)
  // Per throttled reason: when a call was last let through.
  const throttled = useRef(new Map<VersionReason, number>())
  const keyRef = useRef(folderKey)
  keyRef.current = folderKey
  const enqueue = useCallback((b: Book, reason: VersionReason, label?: string): Promise<KeepResult> => {
    const k = keyRef.current
    if (!k) return Promise.resolve({ stored: false })
    const p = queue.current.then(async (): Promise<KeepResult> => {
      if (reason === 'auto') {
        const n = newest.current
        if (n === undefined || (n && Date.now() - n.at < AUTO_VERSION_MS)) return { stored: false }
        if (n && n.json === bookKey(b)) return { stored: false }
        if (Date.now() < autoPausedUntil.current) return { stored: false }
      }
      let r: KeepResult = { stored: false }
      try {
        r = await keepRef.current({ folderKey: k, reason, ...(label ? { label } : {}), book: b })
      } catch (e) {
        console.warn('Could not keep an earlier version', e)
      }
      if (r.full) setVersionsFull(true)
      else if (r.stored) setVersionsFull(false)
      if (r.stored) newest.current = { at: Date.now(), json: bookKey(b) }
      else if (reason === 'auto') autoPausedUntil.current = Date.now() + AUTO_VERSION_MS
      return r
    })
    queue.current = p
    return p
  }, [])
  const keepVersion = useCallback((reason: VersionReason, label?: string, opts?: { throttleMs?: number }) => {
    if (opts?.throttleMs !== undefined) {
      const now = Date.now()
      if (now - (throttled.current.get(reason) ?? -Infinity) < opts.throttleMs) return Promise.resolve({ stored: false })
      throttled.current.set(reason, now)
    }
    return enqueue(h.current, reason, label)
  }, [enqueue, h])
  const newestRef = useRef(newestVersionAt)
  useEffect(() => {
    if (!folderKey) return
    let p: Promise<Newest>
    try { p = (newestRef.current ?? (() => newestStored(folderKey, initial)))() } catch (e) { p = Promise.reject(e) }
    // A version kept meanwhile is newer than anything read.
    p.then((n) => { if (newest.current === undefined) newest.current = n }, () => { if (newest.current === undefined) newest.current = null })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Debounced autosave of every book state after the initial one.
  const saved = useRef<Book | null>(initial)
  const latest = useRef({ book, folderKey, save })
  latest.current = { book, folderKey, save }
  const [backup, setBackup] = useState<Backup>(givenBackup ?? {})
  const backupRef = useRef(backup)
  const underWay = useRef<Promise<boolean>>(Promise.resolve(true))
  const writes = useRef(0)
  const write = useCallback(() => {
    const turn = ++writes.current, last = () => writes.current === turn // only the last one tells how the book stands
    const { book: b, folderKey: k, save: s } = latest.current
    const prev = saved.current
    saved.current = b
    setSaveState('saving')
    const known = backupRef.current
    underWay.current = (known.copy || known.closedKey ? s(k, b, known) : s(k, b)).then(
      () => {
        if (last()) { setSaveState(latest.current.book === b ? 'saved' : 'pending'); void enqueue(b, 'auto') }
        return true
      },
      () => {
        // Forget the failed write so the next flush (debounce, pagehide, unmount) retries it.
        if (saved.current === b) saved.current = prev === b ? null : prev
        if (last()) setSaveState('error')
        return false
      },
    )
  }, [enqueue])
  const flush = useCallback(() => { if (latest.current.book !== saved.current) write() }, [write])
  const keepDraft = useCallback(() => { flush(); return underWay.current }, [flush])
  const settle = useCallback(async () => {
    const { book: b, folderKey: k } = latest.current, known = backupRef.current
    if (byHand && !writes.current && b === saved.current) {
      try { await (known.copy || known.closedKey ? saveFirst(k, b, known) : saveFirst(k, b)) } catch { return false }
    }
    for (;;) {
      const b = latest.current.book
      if (!await keepDraft()) return false
      await queue.current
      if (latest.current.book === b) return true // not edited meanwhile
    }
  }, [keepDraft, byHand, saveFirst])
  /** Notes something about the book's copies, at once: the book itself may never change again. */
  const remember = useCallback((next: Backup) => { backupRef.current = next; setBackup(next); write() }, [write])
  const closeReminder = useCallback(() => remember({ ...backupRef.current, closedKey: digest(latest.current.book) }), [remember])
  useEffect(() => {
    if (book === saved.current) { setSaveState((s) => (s === 'pending' ? 'saved' : s)); return } // undone back to it
    setSaveState('pending')
    const t = setTimeout(flush, AUTOSAVE_DELAY_MS)
    return () => clearTimeout(t)
  }, [book, flush])
  // Best effort when the tab goes away mid-debounce.
  useEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [flush])

  // travelbook.json: remembers which book object was last written, so undoing back to it reads as saved.
  const [projectBook, setProjectBook] = useState<Book | null>(savedProject)
  const [projectBusy, setProjectBusy] = useState(false)
  const [projectTarget, setProjectTarget] = useState<'folder' | 'download' | null>(null)
  const [projectWarning, setProjectWarning] = useState<string | null>(null)
  const busy = useRef(false)
  const persistRef = useRef(persist)
  persistRef.current = persist
  const saveProject = useCallback(async () => {
    const p = persistRef.current
    if (!p || busy.current) return
    busy.current = true
    setProjectBusy(true)
    const b = latest.current.book
    try {
      const r = await p(b)
      const target = typeof r === 'string' ? r : r.target
      let saved = b
      const paths = typeof r === 'string' ? undefined : r.userStickers
      if (paths && paths.some((s) => b.userStickers.find((u) => u.id === s.id)?.relPath !== s.relPath)) {
        // Keep the book in memory (and its autosave) in step with the file: same sticker paths, in every snapshot.
        const rel = new Map(paths.map((s) => [s.id, s.relPath]))
        h.rewrite((x) => {
          const next = x.userStickers.map((u) => (rel.has(u.id) && rel.get(u.id) !== u.relPath ? { ...u, relPath: rel.get(u.id)! } : u))
          return next.every((u, i) => u === x.userStickers[i]) ? x : { ...x, userStickers: next }
        })
        if (latest.current.book === b) saved = h.current
        setTick((t) => t + 1)
      }
      setProjectBook(saved); setProjectError(null); setProjectTarget(target)
      setProjectWarning(typeof r === 'string' ? null : r.versionWarning ?? null)
      if (target === 'download') remember({ ...backupRef.current, copy: { at: new Date().toISOString(), key: digest(b), by: 'download' } })
    } catch (e) {
      if (!(e instanceof Error && e.name === 'SaveCancelled')) setProjectError(e instanceof Error ? e.message : String(e))
    } finally {
      busy.current = false
      setProjectBusy(false)
    }
  }, [h, remember])
  const rewriteQuiet = useCallback((fn: Op) => {
    const before = h.current
    h.rewrite(fn)
    if (h.current === before) return
    const after = h.current
    setProjectBook((pb) => (pb === before ? after : pb))
    // Same for the autosave: an unedited book is not autosaved just because names were found (else the next open
    // would offer the autosave over travelbook.json). An edited one still autosaves, now with the names.
    if (saved.current === before) saved.current = after
    setTick((t) => t + 1)
  }, [h])
  const applyThroughout = useCallback((fn: (b: Book, origin: number) => Book) => {
    const before = h.current
    h.rewrite(fn)
    if (h.current !== before) bump()
  }, [h, bump])
  const projectState: ProjectState = projectBusy ? 'saving' : projectError ? 'error' : book === projectBook ? 'saved' : 'unsaved'

  const api = useMemo<BookApi>(
    () => ({
      book, origin: h.origin, apply, rewriteQuiet, applyThroughout, undo, redo, undoable, canUndo: h.canUndo, canRedo: h.canRedo, saveState, keepDraft, settle,
      projectState, projectError, projectWarning, projectTarget, backup, closeReminder, canSaveProject: !!persist, saveProject, keepVersion, versionsFull,
    }),
    [book, h.origin, apply, rewriteQuiet, applyThroughout, undo, redo, undoable, h.canUndo, h.canRedo, saveState, keepDraft, settle, projectState, projectError, projectWarning, projectTarget, backup, closeReminder, persist, saveProject, keepVersion, versionsFull],
  )
  return createElement(BookContext.Provider, { value: api }, children)
}
