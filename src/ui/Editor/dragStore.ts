// What the pages show while something is dragged. It is kept out of React's state: a move then draws only what moves and
// the lines, not the editor.
import { useSyncExternalStore } from 'react'
import { NO_MARKS, type Marks } from '../../core/snap'

interface Shown { pageId: string; marks: Marks }

let shown: Shown | null = null
const heard = new Set<() => void>()
const listen = (f: () => void) => { heard.add(f); return () => { heard.delete(f) } }
const tell = () => { for (const f of heard) f() }

/** Shows on a page the lines that hold what is dragged; null takes them away. */
export function showMarks(pageId: string, marks: Marks | null): void {
  const next = marks && (marks.lines.length || marks.gaps.length) ? { pageId, marks } : null
  if (!next && !shown) return
  shown = next
  tell()
}
export const useMarks = (pageId: string): Marks => useSyncExternalStore(listen, () => (shown?.pageId === pageId ? shown.marks : NO_MARKS))
