// The open book as React state: a History (undo/redo) behind a context, autosaved to IndexedDB
// 1 s after the last edit.
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Book } from '../core/model'
import { History, type ApplyOptions, type Op } from '../core/ops'
import { autosave } from '../platform/store'

export const AUTOSAVE_DELAY_MS = 1000

export type SaveState = 'saved' | 'pending' | 'saving' | 'error'

export interface BookApi {
  book: Book
  apply(op: Op, opts?: ApplyOptions): void
  undo(): void
  redo(): void
  canUndo: boolean
  canRedo: boolean
  saveState: SaveState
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
  children?: ReactNode
}

export function BookProvider({ initial, folderKey, save = autosave, children }: Props) {
  const history = useRef<History | null>(null)
  history.current ??= new History(initial)
  const [, setTick] = useState(0)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const h = history.current
  const book = h.current

  const bump = useCallback(() => setTick((t) => t + 1), [])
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

  const api = useMemo<BookApi>(
    () => ({ book, apply, undo, redo, canUndo: h.canUndo, canRedo: h.canRedo, saveState }),
    [book, apply, undo, redo, h.canUndo, h.canRedo, saveState],
  )
  return createElement(BookContext.Provider, { value: api }, children)
}
