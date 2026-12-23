// Travel pieces whose words the app's own fonts draw print byte for byte as they did before the device's letters were
// used: hashes of the page's drawing, made with the code before that.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { expect, test } from 'vitest'
import { PIECE_KINDS, newBook, type Element, type FontId, type StyleId } from '../../src/core/model'
import { PIECE_SIZE, sampleFields } from '../../src/core/pieces'
import { buildPdf, type ExportDeps } from '../../src/core/pdf/export'

const buf = (name: string) => { const b = readFileSync(`public/fonts/${name}.ttf`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts: Record<FontId, ArrayBuffer> = {
  caveat: buf('Caveat-VariableFont_wght'), kalam: buf('Kalam-Regular'), 'special-elite': buf('SpecialElite-Regular'), 'patrick-hand': buf('PatrickHand-Regular'),
  shadows: buf('ShadowsIntoLight-Regular'), amatic: buf('AmaticSC-Bold'), playfair: buf('PlayfairDisplay-VariableFont_wght'), nunito: buf('Nunito-VariableFont_wght'),
}
const RECORDED: Record<string, string> = { diary: '9853eddc90bbc0fb', minimal: 'b3ae0da380b73315', vintage: 'cf8fd3a8eb704e8b', scrapbook: 'a356a87da9e2f4ff' }

test('pieces are drawn exactly as before', async () => {
  const deps: ExportDeps = { fonts, loadImage: async () => null, loadSticker: async (id) => ({ kind: 'svg', text: readFileSync(`public/stickers/${id.slice(3)}.svg`, 'utf8') }) }
  const got: Record<string, string> = {}
  for (const theme of ['diary', 'minimal', 'vintage', 'scrapbook'] as StyleId[]) {
    const b = { ...newBook('Trip', 'Me'), theme }
    const elements = PIECE_KINDS.map((kind, i): Element => ({ id: kind, type: 'piece', kind, box: { x: 10, y: 5 + 38 * i, ...PIECE_SIZE[kind] }, rotation: 4 * i, fields: sampleFields(kind, b, '2024-11-05'), color: '#b5452f' }))
    const doc = await PDFDocument.load(await buildPdf(b, { quality: 'print', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }, deps, null, { pages: [{ id: 'p', kind: 'content', background: 'plain', elements }] }))
    const hash = createHash('sha256')
    for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFRawStream && !o.dict.toString().includes('/Type')) hash.update(decodePDFRawStream(o).decode())
    got[theme] = hash.digest('hex').slice(0, 16)
  }
  expect(got).toEqual(RECORDED)
})
