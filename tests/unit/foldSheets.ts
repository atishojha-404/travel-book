// A printer and a pair of hands: prints the sides of a booklet's files on sheets, as different printers do, then folds
// the stack and leafs through it. Written from the paper's side, not from the app's formula.
export interface Half { page: number; upright: boolean }
/** One side of a sheet as one looks at it with the front's text upright, turning it like a page for the back. */
export interface Side { left: Half; right: Half }
export interface Sheet { front: Side; back: Side }
export interface Drawn { left: number; right: number; turned: boolean }
/**
 * flips-short and flips-long print both sides, turning over the upright side edge or the long one. By hand, the backs go
 * on the stack after it was turned over (first sheet on top), or on the stack as it lies (last sheet on top).
 */
export type Printer = 'flips-short' | 'flips-long' | 'hand-turned-over' | 'hand-as-it-lies'

/** How a drawn side looks: a side that is turned round swaps its halves and stands on its head. */
const look = (d: Drawn): Side => {
  const l = { page: d.left, upright: !d.turned }, r = { page: d.right, upright: !d.turned }
  return d.turned ? { left: r, right: l } : { left: l, right: r }
}
const turnRound = (s: Side): Side => ({ left: { ...s.right, upright: !s.right.upright }, right: { ...s.left, upright: !s.left.upright } })

/** `drawn.left` and `.right` are the book's halves before a side is turned round. */
export function print(files: Drawn[][], printer: Printer): Sheet[] {
  if (printer === 'hand-turned-over' || printer === 'hand-as-it-lies') {
    if (files.length !== 2) throw new Error('expected fronts and backs')
    const [fronts, backs] = files
    const n = fronts.length
    return fronts.map((f, i) => ({ front: look(f), back: look(backs[printer === 'hand-turned-over' ? i : n - 1 - i]) }))
  }
  if (files.length !== 1) throw new Error('expected one file')
  const sheets: Sheet[] = []
  for (let i = 0; i < files[0].length; i += 2) {
    const back = look(files[0][i + 1])
    sheets.push({ front: look(files[0][i]), back: printer === 'flips-short' ? back : turnRound(back) })
  }
  return sheets
}

/** The stack folded with the first sheet outside, leafed through from the cover. */
function leaves(sheets: Sheet[]): Half[] {
  // Each sheet is two leaves: the right-hand one (front right, then its reverse) and the left-hand one.
  const first = sheets.flatMap((s) => [s.front.right, s.back.left])
  const second = [...sheets].reverse().flatMap((s) => [s.back.right, s.front.left])
  return [...first, ...second]
}
export const readingOrder = (sheets: Sheet[]): number[] => leaves(sheets).map((h) => h.page)
export const upright = (sheets: Sheet[]): boolean => leaves(sheets).every((h) => h.upright)
