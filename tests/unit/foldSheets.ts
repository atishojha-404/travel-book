// A printer and a pair of hands: prints the sides of a booklet's files on sheets, as different printers do, then folds
// the stack and leafs through it. Written from the paper's side, not from the app's formula.
export interface Half { page: number; upright: boolean }
/** One side of a sheet as one looks at it with the front's text upright, turning it like a page for the back. */
export interface Side { left: Half; right: Half }
export interface Sheet { front: Side; back: Side }
export interface Drawn { left: number; right: number; turned: boolean }
/**
 * flips-short and flips-long print both sides, turning over the upright side edge or the long one. By hand, on a printer
 * that prints the top of the paper after the stack was turned over, or one that prints its underside, as the stack lies.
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
    const over = printer === 'hand-turned-over'
    const sheets = printByHand(files, { comesOut: 'face-up', prints: over ? 'top' : 'underside', turnsRound: false }, { turnedOver: over, halfRound: false })
    if (!sheets) throw new Error('printed over the fronts')
    return sheets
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

/** A printer for one side at a time: how the sheets lie when they come out, which side of the paper in its tray it prints on, and which way round. */
export interface OneSided { comesOut: 'face-up' | 'face-down'; prints: 'top' | 'underside'; turnsRound: boolean; /** Takes its paper from under the pile, as few do. */ fromBelow?: boolean }
/** What the person does with the stack before it goes back in. */
export interface Handling { turnedOver: boolean; halfRound: boolean; /** The backs' file printed last page first. */ backwards?: boolean }

/** The fronts, then the backs, sheet by sheet as the printer takes them off the pile. Null when the backs land on top of the fronts. */
export function printByHand(files: Drawn[][], printer: OneSided, person: Handling): Sheet[] | null {
  if (files.length !== 2) throw new Error('expected fronts and backs')
  const [fronts, backs] = files
  // Each sheet comes out on top of the one before it.
  let pile = fronts.map((_, sheet) => ({ sheet, printedUp: printer.comesOut === 'face-up' })).reverse()
  if (person.turnedOver) pile = pile.reverse().map((s) => ({ ...s, printedUp: !s.printedUp }))
  if (printer.fromBelow) pile = pile.reverse()
  const out: Sheet[] = [], drawn = person.backwards ? [...backs].reverse() : backs
  for (const [i, s] of pile.entries()) {
    if (s.printedUp === (printer.prints === 'top')) return null
    const back = look(drawn[i])
    out[s.sheet] = { front: look(fronts[s.sheet]), back: person.halfRound !== printer.turnsRound ? turnRound(back) : back }
  }
  return out
}
