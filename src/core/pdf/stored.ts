// The letters of long texts: each is stored once in the document, as a form that is an em large and has no colour, and put
// wherever the text has it. Written out in full every time, those of a pasted diary would make many megabytes.
import {
  PDFName, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState, setFillingColor, setStrokingColor, type Color, type PDFDocument, type PDFPage, type PDFRef,
} from 'pdf-lib'
import { SLANT } from '../textLook'
import { lookKey, type LetterLook } from './letters'
import { letterOutline, type LetterAt } from './text'

/** Texts of more characters than this are drawn with letters stored once. */
export const LONG_TEXT = 100

interface Stored { name: PDFName; ref: PDFRef }
/** By document, font file, and glyph with its look; null for one with nothing to see. */
const stored = new WeakMap<PDFDocument, Map<ArrayBuffer, Map<string, Stored | null>>>()

const thousandth = (v: number) => Math.round(v * 1000) / 1000
/** As the outlines of short texts are written, so that both look the same: pdf-lib writes a quadratic curve as `v`. */
const OPERATOR = { M: 'm', L: 'l', Q: 'v', C: 'c', Z: 'h' } as const

function letterForm(doc: PDFDocument, letter: LetterAt, look?: LetterLook): Stored | null {
  const { upem, cmds } = letterOutline(letter, look?.weight)
  if (!cmds.length) return null
  const slant = look?.italic ? SLANT : 0, line = (look?.outline ?? 0) * upem
  const xs: number[] = [], ys: number[] = []
  const path = cmds.map(({ type, values: v }) => {
    const pts: number[] = []
    for (let i = 0; i + 1 < v.length; i += 2) {
      const x = thousandth(v[i] + v[i + 1] * slant), y = thousandth(v[i + 1])
      xs.push(x); ys.push(y); pts.push(x, y)
    }
    return [...pts, OPERATOR[type]].join(' ')
  })
  // Room for the outline, and for the smoothed edge, which some viewers cut off at the box.
  const room = line / 2 + upem / 20
  const ref = doc.context.register(doc.context.flateStream([...(line ? [`1 j ${line} w`] : []), ...path, line ? 'B' : 'f'].join('\n'), {
    Type: 'XObject', Subtype: 'Form', FormType: 1,
    BBox: [Math.min(...xs) - room, Math.min(...ys) - room, Math.max(...xs) + room, Math.max(...ys) + room], Matrix: [1 / upem, 0, 0, 1 / upem, 0, 0], Resources: {},
  }))
  return { name: PDFName.of(`L${ref.objectNumber}`), ref }
}

/** Puts the letters of a line that starts at (x, y) on `page`, `sizePt` large and in `ink`, storing those the document does not have yet. */
export function putLetters(doc: PDFDocument, page: PDFPage, letters: LetterAt[], x: number, y: number, sizePt: number, ink: Color, look?: LetterLook): void {
  let byFont = stored.get(doc)
  if (!byFont) stored.set(doc, byFont = new Map())
  const used = new Set<Stored>()
  const ops = [pushGraphicsState(), setFillingColor(ink), ...(look?.outline ? [setStrokingColor(ink)] : [])]
  for (const l of letters) {
    let known = byFont.get(l.font)
    if (!known) byFont.set(l.font, known = new Map())
    const key = `${l.id}|${lookKey(look)}`
    let form = known.get(key)
    if (form === undefined) known.set(key, form = letterForm(doc, l, look))
    if (!form) continue
    used.add(form)
    ops.push(pushGraphicsState(), concatTransformationMatrix(sizePt, 0, 0, sizePt, thousandth(x + l.x), thousandth(y + l.y)), drawObject(form.name), popGraphicsState())
  }
  if (!used.size) return
  for (const { name, ref } of used) page.node.setXObject(name, ref)
  page.pushOperators(...ops, popGraphicsState())
}
