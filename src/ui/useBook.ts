// The open book as React state: a History (undo/redo) behind a context, autosaved to IndexedDB
// 1 s after the last edit.
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Book } from '../core/model'
import { History, type ApplyOptions, type Op } from '../core/ops'
import { autosave } from '../platform/store'

export const AUTOSAVE_DELAY_MS = 1000

export type SaveState = 'saved' | 'pending' | 'saving' | 'error'
/** What saving travelbook.json reports: where it went, and optionally the sticker paths it used. */
export type PersistResult = 'folder' | 'download' | { target: 'folder' | 'download'; userStickers?: Book['userStickers']; versionWarning?: string }
/** State of travelbook.json (as opposed to the IndexedDB autosave). */
export type ProjectState = 'saved' | 'unsaved' | 'saving' | 'error'

export interface BookApi {
  book: Book
  apply(op: Op, opts?: ApplyOptions): void
  /**
   * Applies `fn` to the book and every undo/redo snapshot without an undo step, for facts found out rather than
   * edits (photo place names). A book that was saved stays saved.
   */
  rewriteQuiet(fn: Op): void
  undo(): void
  redo(): void
  canUndo: boolean
  canRedo: boolean
  saveState: SaveState
  /** Whether the book on screen is what travelbook.json holds (written to the folder or downloaded). */
  projectState: ProjectState
  projectError: string | null
  /** Set when the save went through but the previous copy could not be kept; cleared by the next save. */
  projectWarning: string | null
  /** Where the last save went; null before the first save in this session. */
  projectTarget: 'folder' | 'download' | null
  /** False when the provider was given no way to save the project. */
  canSaveProject: boolean
  saveProject(): Promise<void>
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
  save?: (folderKey: string, book: Book) => Promise<void>
  /** Writes or downloads travelbook.json; reports where it went. */
  persist?: (book: Book) => Promise<PersistResult>
  /** The book that travelbook.json already holds (the one it was opened from), if any. */
  savedProject?: Book | null
  children?: ReactNode
}

export function BookProvider({ initial, folderKey, save = autosave, persist, savedProject = null, children }: Props) {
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
  const undo = useCallback(() => { if (h.undo()) bump() }, [h, bump])
  const redo = useCallback(() => { if (h.redo()) bump() }, [h, bump])

  // Debounced autosave of every book state after the initial one.
  const saved = useRef<Book>(initial)
  const latest = useRef({ book, folderKey, save })
  latest.current = { book, folderKey, save }
  const flush = useCallback(() => {
    const { book: b, folderKey: k, save: s } = latest.current
    if (b === saved.current) return
    const prev = saved.current
    saved.current = b
    setSaveState('saving')
    s(k, b).then(
      () => setSaveState(latest.current.book === b ? 'saved' : 'pending'),
      () => {
        // Forget the failed write so the next flush (debounce, pagehide, unmount) retries it.
        if (saved.current === b) saved.current = prev
        setSaveState('error')
      },
    )
  }, [])
  useEffect(() => {
    if (book === saved.current) return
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
    } catch (e) {
      if (!(e instanceof Error && e.name === 'SaveCancelled')) setProjectError(e instanceof Error ? e.message : String(e))
    } finally {
      busy.current = false
      setProjectBusy(false)
    }
  }, [h])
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
  const projectState: ProjectState = projectBusy ? 'saving' : projectError ? 'error' : book === projectBook ? 'saved' : 'unsaved'

  const api = useMemo<BookApi>(
    () => ({
      book, apply, rewriteQuiet, undo, redo, canUndo: h.canUndo, canRedo: h.canRedo, saveState,
      projectState, projectError, projectWarning, projectTarget, canSaveProject: !!persist, saveProject,
    }),
    [book, apply, rewriteQuiet, undo, redo, h.canUndo, h.canRedo, saveState, projectState, projectError, projectWarning, projectTarget, persist, saveProject],
  )
  return createElement(BookContext.Provider, { value: api }, children)
}
