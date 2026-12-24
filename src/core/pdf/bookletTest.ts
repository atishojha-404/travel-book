// The test sheet: a little booklet of numbers, laid out by the same code as the real one, that says of itself whether the
// printer does what was chosen, and what to choose if it doesn't.
import { newBook, uid, type Book, type Element, type Page } from '../model'
import { MARGIN_MM, PAPERS, bookletFiles, placePage, type BookletFile, type BookletSettings } from './booklet'
import { TURN_NAMES, handCures, stackStep } from './bookletWords'
import { fileNameFor } from './plan'

const INK = '#1f1f1f'
type Text = Extract<Element, { type: 'text' }>

/** `frame`: how large (mm) the book's own pages come out. */
export function bookletTest(book: Book, s: Pick<BookletSettings, 'paper' | 'turn' | 'stackAsItLies'>): { book: Book; files: BookletFile[]; frame: { w: number; h: number } } {
  const sheet = PAPERS[s.paper]
  // Pages as large as the paper allows, so everything on them is printed at the size it has here.
  const w = sheet.w / 2 - MARGIN_MM, h = sheet.h - 2 * MARGIN_MM, k = h / 200
  const frame = placePage(book.trim, s.paper)
  const hand = s.turn === 'hand', count = hand ? 8 : 4
  const say = (text: string, y: number, height: number, sizePt: number, more: Partial<Text> = {}): Text =>
    ({ id: uid(), type: 'text', box: { x: 12 * k, y: y * k, w: w - 24 * k, h: height * k }, rotation: 0, text, font: 'nunito', sizePt: sizePt * k, color: INK, align: 'center', ...more })
  const size = `The frame is as large as your book's pages will be: ${Math.round(frame.w)}\u00a0×\u00a0${Math.round(frame.h)}\u00a0mm. Smaller, or cut off? Print at actual size (100%).`

  const words = (n: number): Text[] => {
    if (n === count) return [say(size, 136, 30, 13)]
    if (hand) {
      // All on the front page, outside the numbers' band, where nothing lands when the backs are printed over the fronts.
      if (n !== 1) return []
      const { overprinted, upsideDown, order } = handCures(s)
      return [
        say('Test sheets', 2, 10, 18),
        say(`${stackStep(s.stackAsItLies)} and print “2 backs”. Then fold both sheets together on the line, with this page outside, and leaf through. If the numbers go from 1 to 8, all the right way up, the setting is right.`, 15, 44, 12),
        say('If not, take the first of these that fits:', 137, 7, 11),
        ...[overprinted, upsideDown, order].map((t, i) => say(t, [145, 163, 176][i], [17, 12, 23][i], 10.5, { align: 'left' })),
      ]
    }
    if (n === 1) return [say('Test sheet', 22, 12, 20), say('Fold the sheet on the line, with this page outside, and leaf through. If the numbers go from 1 to 4, all the right way up, the setting is right.', 136, 30, 13)]
    return [say(n === 2
      ? `Upside down, with page 1 the right way up? Choose “${TURN_NAMES[s.turn === 'short' ? 'long' : 'short']}” and make a new test.`
      : `Are 2 and 3 on a sheet of their own? Switch on printing on both sides, or choose “${TURN_NAMES.hand}”.`, 136, 30, 13)]
  }
  const pages = Array.from({ length: count }, (_, i): Page => ({
    id: uid(), kind: 'notes', background: 'plain', paperColor: '#ffffff', elements: [
      // The numbers' band is as far from the top as from the bottom, so it is the same one on a back that is upside down.
      say(String(i + 1), 66, 68, 148),
      ...words(i + 1),
      // Along the fold, on the outside of each sheet.
      ...(i % 2 === 0 && i < count / 2 ? [say('Fold here', 0, 0, 14, { rotation: -90, box: { x: -20 * k, y: h / 2 - 4 * k, w: 50 * k, h: 8 * k } })] : []),
    ],
  }))
  const test: Book = { ...newBook(`${book.title} - booklet test`, ''), theme: 'minimal', trim: { w, h, preset: 'custom' }, bleed: 0, pages }
  return { book: test, frame, files: bookletFiles(pages, s, null, (part) => fileNameFor(book.title, null, 'pdf', ` - booklet test${part}`)) }
}
