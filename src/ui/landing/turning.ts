// How the book of the landing page moves, from one number `at`: 0 closed with the front up, 1 to 5 open at that step,
// 6 closed with the back up. Between two whole numbers one leaf is on its way. No screen in here, only numbers.
export const LEAVES = 6
export const LAST = LEAVES
/** How much of the way from one step to the next the leaf moves; at both ends the book lies still, to be looked at. */
const MOVING = 0.7

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** A place that is none is the beginning. */
export const placeOf = (at: number): number => (Number.isNaN(at) ? 0 : clamp(at, 0, LAST))
/** How far leaf `n` has turned, 0 to 1, slow at both ends. */
function turned(at: number, n: number): number {
  const t = clamp((placeOf(at) - n - (1 - MOVING) / 2) / MOVING, 0, 1)
  return t * t * (3 - 2 * t)
}

/** Degrees: 0 on the right, -180 on the left. */
export const leafTurn = (at: number, n: number): number => { const t = turned(at, n); return t === 0 ? 0 : -180 * t }
/** Its place in the pile it lies on, from 1: the first leaf is on top on the right and at the bottom on the left. */
export const leafLift = (at: number, n: number): number => { const t = turned(at, n); return (LEAVES - n) * (1 - t) + (n + 1) * t }
/** How many leaves lie on the right and on the left: how thick the book is there. */
export function piles(at: number): { right: number; left: number } {
  let left = 0
  for (let n = 0; n < LEAVES; n++) left += turned(at, n)
  return { right: LEAVES - left, left }
}
/** Closed, the book is on one side of its spine. So much, in page widths, puts it back in the middle. */
export const bookShift = (at: number): number => (turned(at, 0) - 1 + turned(at, LEAVES - 1)) / 2
/** The leaves to draw: those that can be seen, and the two covers, which stand out all around. */
export function facesNear(at: number): readonly number[] {
  const n = Math.floor(placeOf(at))
  return [...new Set([0, n - 1, n, n + 1, LEAVES - 1])].filter((i) => i >= 0 && i < LEAVES).sort((a, b) => a - b)
}
