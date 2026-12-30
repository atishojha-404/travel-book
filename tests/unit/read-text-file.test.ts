// Reading a text file someone saved a diary in: which letters its bytes are, and what is no text.
import { describe, expect, it } from 'vitest'
import { readTextFile } from '../../src/ui/readTextFile'

const file = (...parts: BlobPart[]) => new File(parts, 'diary.txt')
const bytes = (...b: number[]) => new Uint8Array(b)
const utf16 = (text: string, little: boolean) => {
  const out = new DataView(new ArrayBuffer(2 + 2 * text.length))
  out.setUint16(0, 0xfeff, little)
  for (let i = 0; i < text.length; i++) out.setUint16(2 + 2 * i, text.charCodeAt(i), little)
  return out.buffer
}

describe('readTextFile', () => {
  it('reads UTF-8, with its mark or without', async () => {
    expect(await readTextFile(file('5 Nov Kathmandu – काठमाडौं 🏔'))).toEqual({ text: '5 Nov Kathmandu – काठमाडौं 🏔' })
    expect(await readTextFile(file(bytes(0xef, 0xbb, 0xbf), 'Lukla'))).toEqual({ text: 'Lukla' })
  })
  it('reads UTF-16 with its mark, either way round', async () => {
    for (const little of [true, false]) expect(await readTextFile(file(utf16('Tag 3: Übermüdet', little)))).toEqual({ text: 'Tag 3: Übermüdet' })
  })
  it('reads what is no UTF-8 as Windows-1252', async () => {
    // Dashes and the euro sign are tried in a real browser (paste-diary.spec.ts): newer versions of Node get them wrong.
    expect(await readTextFile(file(bytes(0x43, 0x61, 0x66, 0xe9, 0x20, 0x35)))).toEqual({ text: 'Café 5' })
  })
  it('makes line ends one kind, as the text box does', async () => {
    expect(await readTextFile(file('a\r\nb\rc\n'))).toEqual({ text: 'a\nb\nc\n' })
  })
  it('says that Word, PDF, rich text and pictures are no plain text', async () => {
    const not = { problem: 'not-text' }
    expect(await readTextFile(file('a\0b'))).toEqual(not)
    expect(await readTextFile(file('PK\x03\x04 word/document.xml'))).toEqual(not)
    expect(await readTextFile(file('%PDF-1.7 no zero in here'))).toEqual(not)
    expect(await readTextFile(file('{\\rtf1\\ansi Lukla}'))).toEqual(not)
    expect(await readTextFile(file(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10)))).toEqual(not)
    expect(await readTextFile(file(bytes(0x89, 0x50, 0x4e, 0x47), new Uint8Array(3_000_000)))).toEqual(not)
  })
  it('does not read on in a text far too long to paste', async () => {
    expect(await readTextFile(file('a'.repeat(1_600_000)))).toEqual({ problem: 'too-long' })
    expect(await readTextFile(file('a'.repeat(250_000)))).toEqual({ text: 'a'.repeat(250_000) })
  })
  it('a file that has gone can not be read', async () => {
    const gone = { size: 5, slice: () => ({ arrayBuffer: () => Promise.reject(new Error('gone')) }) } as unknown as File
    expect(await readTextFile(gone)).toEqual({ problem: 'unreadable' })
  })
})
