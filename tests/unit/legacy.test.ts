// A project saved before the book look (hand-written, version 1, theme 'diary', no paper, cover or style fields)
// still loads, saves back byte for byte, and gets today's paper on screen and in the PDF.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { paperSpec } from '../../src/core/paper'
import { parseProject, toJson } from '../../src/core/serialize'
import { background } from '../../src/ui/render/PageView'

const text = readFileSync(new URL('../fixtures/legacy-diary.travelbook.json', import.meta.url), 'utf8')

describe('a pre-book-look project', () => {
  it('has none of the new fields', () => {
    const raw = JSON.parse(text)
    expect(raw.version).toBe(1)
    expect(raw.theme).toBe('diary')
    expect('cover' in raw).toBe(false)
    for (const p of raw.pages) for (const k of ['paperColor', 'bgPhotoId', 'bgFade', 'illustration']) expect(k in p).toBe(false)
    expect(raw.pages.map((p: { kind: string }) => p.kind)).toEqual(['cover', 'crew', 'dedication', 'content', 'notes', 'back'])
  })

  it('loads and re-saves byte-identically', () => {
    const { book, savedAt, skipped } = parseProject(text)
    expect(skipped).toEqual([])
    expect(toJson(book, { savedAt: savedAt! })).toBe(text)
  })

  it('gets today\'s paper: kraft, plain and lined with the 8 mm blue rule', () => {
    const { book } = parseProject(text)
    const spec = (id: string) => paperSpec(book.pages.find((p) => p.id === id)!, book)
    const css = (id: string) => background(book.pages.find((p) => p.id === id)!, book, 3)
    for (const id of ['cover', 'back']) {
      expect(spec(id)).toEqual({ base: '#6b4a2b', pattern: null, ink: spec(id).ink, texture: null, cover: null, photo: null, band: null, illustration: null })
      expect(css(id)).toEqual({ background: '#6b4a2b' })
    }
    expect(spec('n1')).toMatchObject({ base: '#fffdf8', pattern: null, texture: null, photo: null, illustration: null })
    expect(css('n1')).toEqual({ background: '#fffdf8' })
    for (const id of ['crew', 'ded', 'd1']) {
      // LINE_RGB (70, 100, 150) at 0.16 over #f3ead8, pre-blended for the PDF.
      expect(spec(id)).toEqual({ base: '#f3ead8', pattern: 'lines', ink: '#d7d5cd', texture: null, cover: null, photo: null, band: null, illustration: null })
      expect(css(id)).toEqual({
        backgroundColor: '#f3ead8',
        backgroundImage: 'repeating-linear-gradient(to bottom, transparent 0, transparent 23px, rgba(70, 100, 150, 0.16) 23px, rgba(70, 100, 150, 0.16) 24px)',
      })
    }
  })
})
