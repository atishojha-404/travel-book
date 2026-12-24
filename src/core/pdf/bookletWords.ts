// What the card and the test sheet say about printing the backs. By hand one question decides it, whether the stack is
// turned over before it goes back in: the order of the backs, the steps and the cures below all follow from it.
import type { BookletSettings, HomePaper, HomeTurn } from './booklet'

export const TURN_NAMES = { short: 'Both sides, flip on short edge', long: 'Both sides, flip on long edge', hand: 'One side at a time' } as const
export const STACK_NAME = 'My printer needs the stack put back without turning it over'

export const turnHint = (turn: HomeTurn, asItLies: boolean): string => ({
  short: 'The usual way for booklets.', long: 'For printers that only flip on the long edge: the backs are turned round for you.',
  hand: `You ${asItLies ? 'put the stack back as it lies' : 'turn the stack over'} and print the backs yourself.`,
})[turn]

/** How the stack goes back in for the backs, as a sentence's beginning. */
export const stackStep = (asItLies: boolean): string =>
  asItLies ? 'Put the whole stack back in the printer as it lies, without turning it over,' : 'Turn the whole stack over, put it back in the printer'

export function bookletSteps(s: { paper: HomePaper; turn: HomeTurn; stackAsItLies: boolean }, several: boolean): string[] {
  const print = several ? 'One booklet at a time: print' : 'Print'
  return [
    ...(s.turn === 'hand' ? [
      `${print} the file “1 fronts” on ${s.paper} at actual size (100%), on one side.`,
      `${stackStep(s.stackAsItLies)} and print “2 backs”, just as you did for the test sheets that came out right.`,
    ] : [`${print} it on ${s.paper} at actual size (100%), on both sides, with “Flip on ${s.turn} edge”.`]),
    'Keep the sheets in order and fold them all together down the middle, the front cover outside.',
    'Staple twice on the fold. A long-arm stapler reaches it; needle and thread work too.',
  ]
}

/**
 * By hand: what to do about test sheets that came out wrong. They are meant to be taken in this order, the first that
 * fits: each is right only once the ones before it are out of the way.
 */
export function handCures({ stackAsItLies }: Pick<BookletSettings, 'stackAsItLies'>): { overprinted: string; upsideDown: string; order: string } {
  const change = `${stackAsItLies ? 'untick' : 'tick'} “${STACK_NAME}” and make a new test`
  return {
    overprinted: `Backs printed on top of the fronts? ${stackAsItLies
      ? `If you put the stack back as it lay, ${change}. If you turned it over, don't.`
      : `If you turned the stack over, ${change}. If you didn't, turn it over.`}`,
    upsideDown: 'Some numbers upside down? Turn the stack half round before you put it back in, and print the test again.',
    // Done as it says and still out of order: one of the few printers that take their paper from under the pile.
    order: `All the right way up, but out of order? If you did as it says above, leave the tick as it is and print the test again, “2 backs” in reverse order (a choice in the print window). If not, ${change}.`,
  }
}
