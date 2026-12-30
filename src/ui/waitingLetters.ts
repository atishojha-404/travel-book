// Changes to the letters of the writing that wait for a font to come (withItsFonts in measureWriting.ts), and what Undo does
// about them: nobody sees that they wait, so to the person they are done.
import type { Book } from '../core/model'
import type { Op } from '../core/ops'

export interface Waiting {
  op: Op
  /** The book as it was before the change; for one made while typing, as it was before the typing. */
  from: Book
  /** Made while typing, so it and the words are one undo step. */
  typing: boolean
}
let all: Waiting[] = []

export const addWaiting = (w: Waiting): void => { all.push(w) }
export const anyWaiting = (): boolean => all.length > 0
/** The book as it will be once the waiting changes are made. */
export const withWaiting = (b: Book): Book => all.reduce((out, w) => w.op(out), b)
/** Its turn has come; false when Undo took it back meanwhile. */
export function takeWaiting(w: Waiting): boolean {
  const there = all.includes(w)
  all = all.filter((x) => x !== w)
  return there
}

/**
 * Undo is pressed, with the book `now` and `before` the one it would go back to. True when a change that waits was the last
 * thing done: that one is dropped, and nothing else is to be undone. Those that belong to the step undone go with it.
 */
export function undoWaiting(now: Book, before: Book | undefined): boolean {
  if (all.at(-1)?.from === now) { all.pop(); return true }
  while (all.at(-1)?.typing && all.at(-1)!.from === before) all.pop()
  return false
}
