// Reads a PDF with pdf.js and tells what was filled where: each filled path's colour and its box on the page (pt from the
// bottom-left), and whether it is the right way up.
import '../../src/platform/oldBrowsers'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'

type M = [number, number, number, number, number, number]
export interface Fill { color: string; x0: number; y0: number; x1: number; y1: number; upright: boolean; clip: [number, number, number, number] | null }
export interface ReadPage { w: number; h: number; fills: Fill[]; images: Fill[]; strokes: Fill[] }

const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
]
function bounds(m: M, [x0, y0, x1, y1]: ArrayLike<number> & Iterable<number>): [number, number, number, number] {
  const xs = [x0, x1].flatMap((x) => [y0, y1].map((y) => m[0] * x + m[2] * y + m[4])), ys = [x0, x1].flatMap((x) => [y0, y1].map((y) => m[1] * x + m[3] * y + m[5]))
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

export async function readPdf(bytes: Uint8Array): Promise<ReadPage[]> {
  const task = getDocument({ data: bytes.slice(), useSystemFonts: false, verbosity: 0 })
  const doc = await task.promise
  const out: ReadPage[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const [, , w, h] = page.view
    const { fnArray, argsArray } = await page.getOperatorList()
    let m: M = [1, 0, 0, 1, 0, 0], color = '#000000', clip: Fill['clip'] = null
    const stack: { m: M; color: string; clip: Fill['clip'] }[] = []
    const fills: Fill[] = [], images: Fill[] = [], strokes: Fill[] = []
    const add = (to: Fill[], box: ArrayLike<number> & Iterable<number>) => { const [x0, y0, x1, y1] = bounds(m, box); to.push({ color, x0, y0, x1, y1, upright: m[0] > 0 && m[3] > 0, clip }) }
    fnArray.forEach((fn, i) => {
      const args = argsArray[i]
      if (fn === OPS.save) stack.push({ m, color, clip })
      else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) ({ m, color, clip } = stack.pop()!)
      else if (fn === OPS.transform) m = mul(m, args as M)
      else if (fn === OPS.paintFormXObjectBegin) { stack.push({ m, color, clip }); m = mul(m, [...args[0]] as M); clip = bounds(m, args[1]) }
      else if (fn === OPS.setFillRGBColor) color = String(args[0])
      else if (fn === OPS.constructPath && (args[0] === OPS.fill || args[0] === OPS.eoFill) && args[2]) add(fills, args[2])
      else if (fn === OPS.constructPath && (args[0] === OPS.stroke || args[0] === OPS.closeStroke) && args[2]) add(strokes, args[2])
      else if (fn === OPS.paintImageXObject) add(images, [0, 0, 1, 1])
    })
    out.push({ w, h, fills, images, strokes })
  }
  await task.destroy()
  return out
}
