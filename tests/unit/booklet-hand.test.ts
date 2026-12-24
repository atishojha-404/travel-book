// Printing one side at a time: whatever printer it is and whatever was done with the stack, the words on the test sheets
// and the card lead to a right booklet. The words themselves are followed here, so they can't part from the order.
import { describe, expect, test } from 'vitest'
import { newBook } from '../../src/core/model'
import { bookletSides } from '../../src/core/pdf/booklet'
import { bookletTest } from '../../src/core/pdf/bookletTest'
import { STACK_NAME, bookletSteps, handCures, turnHint } from '../../src/core/pdf/bookletWords'
import { printByHand, readingOrder, upright, type Handling, type OneSided } from './foldSheets'

interface State extends Handling { ticked: boolean }
const book = newBook('Trip', '')
const testOf = (ticked: boolean) => bookletTest(book, { paper: 'A4', turn: 'hand', stackAsItLies: ticked })
const frontPage = (ticked: boolean): string[] => testOf(ticked).files[0].pages[0].elements.flatMap((e) => (e.type === 'text' ? [e.text] : []))
const bools = [false, true]
const printers = bools.flatMap((fromBelow) => bools.flatMap((up) => bools.flatMap((top) => bools.map((turnsRound): OneSided => ({ comesOut: up ? 'face-up' : 'face-down', prints: top ? 'top' : 'underside', turnsRound, fromBelow })))))
const usual = printers.filter((p) => !p.fromBelow)
const inOrder = (n: number[]) => n.every((p, i) => p === i)

type Sight = 'overprinted' | 'upsideDown' | 'order' | 'right'
function look(pages: number, p: OneSided, s: State): Sight {
  const sheets = printByHand(bookletSides(pages, 'hand', s.ticked), p, s)
  if (!sheets) return 'overprinted'
  if (!upright(sheets)) return 'upsideDown'
  return inOrder(readingOrder(sheets)) ? 'right' : 'order'
}
/** What the card's steps have one do with the stack. */
function stepSaysTurn(ticked: boolean): boolean {
  const step = bookletSteps({ paper: 'A4', turn: 'hand', stackAsItLies: ticked }, false)[1]
  const lies = /^Put the whole stack back in the printer as it lies, without turning it over, and print “2 backs”, just as you did for the test sheets that came out right\.$/.test(step)
  if (!lies) expect(step).toBe('Turn the whole stack over, put it back in the printer and print “2 backs”, just as you did for the test sheets that came out right.')
  return !lies
}
/** Does what the sentence says. */
function follow(words: string, s: State): State {
  const retick = (by = words): State => {
    const m = /(untick|tick) “([^”]+)” and make a new test/i.exec(by)!
    expect(m[2]).toBe(STACK_NAME)
    const ticked = m[1].toLowerCase() === 'tick'
    expect(ticked).toBe(!s.ticked) // never told to tick what is ticked
    return { ...s, ticked, turnedOver: stepSaysTurn(ticked) }
  }
  if (words.startsWith('Some numbers upside down?')) { expect(words).toContain('Turn the stack half round'); return { ...s, halfRound: !s.halfRound } }
  if (words.startsWith('All the right way up, but out of order?')) {
    const did = /If you did as it says above, leave the tick as it is and print the test again, “2 backs” in reverse order .*? If not, (.*)$/.exec(words)!
    return s.turnedOver === stepSaysTurn(s.ticked) ? { ...s, backwards: !s.backwards } : retick(did[1])
  }
  expect(words).toMatch(/^Backs printed on top of the fronts\?/)
  if (words.includes('If you turned the stack over, ')) return s.turnedOver ? retick() : (expect(words).toMatch(/If you didn't, turn it over\.$/), { ...s, turnedOver: true })
  expect(words).toContain('If you put the stack back as it lay, ')
  return s.turnedOver ? (expect(words).toMatch(/If you turned it over, don't\.$/), { ...s, turnedOver: false }) : retick()
}

describe('one side at a time', () => {
  test.each(printers)('the words lead to a right booklet from every start: %o', (p) => {
    for (const turnedOver of bools) for (const halfRound of bools) for (const ticked of bools) {
      let s: State = { turnedOver, halfRound, ticked }
      const seen: Sight[] = []
      for (let sight = look(8, p, s); sight !== 'right'; sight = look(8, p, s)) {
        seen.push(sight)
        expect(seen.length, JSON.stringify([p, turnedOver, halfRound, ticked, seen])).toBeLessThanOrEqual(p.fromBelow ? 4 : 3)
        // The front page says what to do about it, and has the cures in the order they are to be taken.
        const words = handCures({ stackAsItLies: s.ticked })
        expect(frontPage(s.ticked).filter((t) => /^(Backs|Some|All) /.test(t))).toEqual([words.overprinted, words.upsideDown, words.order])
        s = follow(words[sight], s)
      }
      if (!p.fromBelow) { expect(new Set(seen).size).toBe(seen.length); expect(s.backwards).toBeUndefined() } // no cure has to be taken twice, nor the rare one
      // And the card's steps say what now works. (Fed from below, not doing as it says can come out right by itself.)
      if (!p.fromBelow || turnedOver === stepSaysTurn(ticked)) expect(s.turnedOver).toBe(stepSaysTurn(s.ticked))
      for (const n of [4, 20, 64]) expect(look(n, p, s)).toBe('right')
    }
  })

  test('half the printers are right with the box ticked, half without, following the steps', () => {
    const right = (ticked: boolean) => usual.filter((p) => look(8, p, { ticked, turnedOver: stepSaysTurn(ticked), halfRound: p.turnsRound }) === 'right')
    expect(right(false)).toHaveLength(4)
    expect(right(true)).toHaveLength(4)
    expect([...right(false), ...right(true)]).toHaveLength(new Set([...right(false), ...right(true)]).size)
  })

  test("the choice's hint says the same as the step", () => {
    expect(turnHint('hand', false)).toBe('You turn the stack over and print the backs yourself.')
    expect(turnHint('hand', true)).toBe('You put the stack back as it lies and print the backs yourself.')
    for (const ticked of bools) expect(frontPage(ticked)[2].startsWith(bookletSteps({ paper: 'A4', turn: 'hand', stackAsItLies: ticked }, false)[1].replace(/, just as .*/, '.'))).toBe(true)
  })

  test('the front page can be read when the backs were printed over it, either way up', () => {
    for (const ticked of bools) for (const paper of ['A4', 'Letter', 'A3', 'Tabloid'] as const) {
      const t = bookletTest(book, { paper, turn: 'hand', stackAsItLies: ticked }), h = t.book.trim.h
      const [front] = t.files[0].pages, number = (e: { type: string; text?: string }) => /^\d$/.test(e.text ?? '')
      const words = front.elements.filter((e) => !number(e as never) && e.rotation === 0)
      expect(words.length).toBe(6)
      for (const side of t.files[1].sides) for (const i of [side.left, side.right]) for (const over of t.files[1].pages[i].elements) for (const { box } of words) {
        for (const y of [over.box.y, h - over.box.y - over.box.h]) expect(box.y + box.h <= y + 1e-6 || box.y >= y + over.box.h - 1e-6, `${paper} ${i + 1}`).toBe(true)
      }
      for (const { box } of words) { expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.h).toBeLessThanOrEqual(h + 1e-6) }
      // Nor do they cover each other.
      const boxes = words.map((e) => e.box).sort((a, b) => a.y - b.y)
      boxes.slice(1).forEach((b, i) => expect(b.y).toBeGreaterThanOrEqual(boxes[i].y + boxes[i].h - 1e-6))
    }
  })
})
