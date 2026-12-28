// What the pages show while something is dragged. It is kept out of React's state: a move then draws only what moves and
// the lines, not the editor.
import { useSyncExternalStore } from 'react'
import type { Box, Element, Mm } from '../../core/model'
import { NO_MARKS, type Marks } from '../../core/snap'

/** A box drawn on the paper, and what it touches. */
export interface Lasso { pageId: string; box: Box; on: readonly Element[] }
type Way = { dx: Mm; dy: Mm }

let marks: { pageId: string; marks: Marks } | null = null
let way: { pageId: string; by: Way } | null = null
let lasso: Lasso | null = null
let dragging = false

const heard = new Set<() => void>()
const listen = (f: () => void) => { heard.add(f); return () => { heard.delete(f) } }
const tell = () => { for (const f of heard) f() }

/** Whether the mouse, a pen or a finger is moving something. */
export const isDragging = (): boolean => dragging
export const noteDragging = (on: boolean): void => { dragging = on }

/** Shows on a page the lines that hold what is dragged; null takes them away. */
export function showMarks(pageId: string, now: Marks | null): void {
  const next = now && (now.lines.length || now.gaps.length) ? { pageId, marks: now } : null
  if (!next && !marks) return
  marks = next
  tell()
}
export const useMarks = (pageId: string): Marks => useSyncExternalStore(listen, () => (marks?.pageId === pageId ? marks.marks : NO_MARKS))

/** How far the selected things of a page have been dragged together. */
export function showWay(pageId: string, by: Way | null): void { way = by && { pageId, by }; tell() }
/** The same for one of them; null for a thing that is not (`pageId` null), or while they lie still. */
export const useWay = (pageId: string | null): Way | null => useSyncExternalStore(listen, () => (pageId !== null && way?.pageId === pageId ? way.by : null))

export function showLasso(now: Lasso | null): void { if (now !== lasso) { lasso = now; tell() } }
export const useLasso = (pageId: string): Lasso | null => useSyncExternalStore(listen, () => (lasso?.pageId === pageId ? lasso : null))
