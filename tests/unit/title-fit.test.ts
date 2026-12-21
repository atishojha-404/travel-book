// Special-page titles fit on one line in every book language and style on the smallest square book (6 × 6 inch),
// measured with the PDF's own text layout and the real fonts, and print in full (never shortened with "…").
import { readFileSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'
import { LANGS, say, type LangId } from '../../src/core/lang'
import { buildSpecial, type SpecialKind } from '../../src/core/layout/specialPages'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Element, type FontId, type StyleId } from '../../src/core/model'
import { buildPdf, type ExportDeps, type TraceEvent } from '../../src/core/pdf/export'
import { layoutText } from '../../src/core/pdf/text'
import { STYLES } from '../../src/core/styles'
import { mmToPt } from '../../src/core/units'

type TextEl = Extract<Element, { type: 'text' }>

const buf = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts: Record<FontId, ArrayBuffer> = {
  caveat: buf('public/fonts/Caveat-VariableFont_wght.ttf'),
  kalam: buf('public/fonts/Kalam-Regular.ttf'),
  'special-elite': buf('public/fonts/SpecialElite-Regular.ttf'),
  'patrick-hand': buf('public/fonts/PatrickHand-Regular.ttf'),
  shadows: buf('public/fonts/ShadowsIntoLight-Regular.ttf'),
  amatic: buf('public/fonts/AmaticSC-Bold.ttf'),
  playfair: buf('public/fonts/PlayfairDisplay-VariableFont_wght.ttf'),
  nunito: buf('public/fonts/Nunito-VariableFont_wght.ttf'),
}

const KINDS: SpecialKind[] = ['stats', 'packing', 'moments', 'awards', 'map']
const SIX_IN = 152.4
const KM_LAT = 1 / 111.195
const its: MediaItem[] = [0, 1, 2, 3].map((i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg', takenAt: `2024-11-0${2 + i}T09:00:00`, camera: null, orientation: 1, width: 400, height: 300,
  ...(i < 3 ? { gps: [27.7 + i * 1.7 * KM_LAT, 85.3] as [number, number] } : {}),
}))

function sixInch(lang: LangId, theme: StyleId): Book {
  const b = newBook('Nepal 2024', 'Asha')
  return {
    ...b, ...(lang !== 'en' ? { lang: lang as Exclude<LangId, 'en'> } : {}), theme,
    trim: { w: SIX_IN, h: SIX_IN, preset: 'custom' },
    dateRange: ['2024-11-02', '2024-11-05'], picks: its.map((i) => i.id),
    crew: [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Bikash' }],
    pages: [],
  }
}

function deps(events: TraceEvent[]): ExportDeps {
  const loadImage = vi.fn(async () => null)
  const loadSticker = vi.fn(async (id: string) => ({ kind: 'svg' as const, text: readFileSync(`public/stickers/${id.slice(3)}.svg`, 'utf8') }))
  return { loadImage, loadSticker, fonts, trace: (e) => events.push(e) }
}

describe('special-page titles on a 6 × 6 inch book', () => {
  for (const theme of Object.keys(STYLES) as StyleId[]) {
    test(`${theme}: every language's five titles lay out on one line and print in full`, async () => {
      const failures: string[] = []
      for (const lang of LANGS) {
        const base = sixInch(lang, theme)
        const pages = KINDS.flatMap((k) => buildSpecial(k, base, its, 'right').slice(0, 1))
        const book = { ...base, pages }
        const titles = pages.map((p) => p.elements.find((e): e is TextEl => e.type === 'text' && e.said?.key === 'specialTitle')!)
        titles.forEach((t, i) => {
          expect(t.text).toBe(say(lang, { key: 'specialTitle', args: [KINDS[i]] }))
          const layout = layoutText(t.text, { primary: fonts[t.font], fallback: fonts.kalam }, t.sizePt, mmToPt(t.box.w), t.align)
          if (layout.lines.length !== 1 || layout.lines[0].text !== t.text) failures.push(`${lang} ${KINDS[i]} "${t.text}" ${t.font} ${t.sizePt.toFixed(1)}pt → ${layout.lines.length} lines`)
        })
        const events: TraceEvent[] = []
        await buildPdf(book, { quality: 'screen', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }, deps(events), null)
        const drawn = events.flatMap((e) => (e.type === 'text' && e.text ? [e.text] : []))
        for (const t of titles) expect(drawn).toContain(t.text)
      }
      expect(failures).toEqual([])
    }, 30_000)
  }
})
