// The front cover's title and dates after a rename, an edit on the page, another language or a look: what is still where
// and as big as the app put it is fitted to its new words, and what the owner sized or placed stays.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyLook, lookOf } from '../../src/core/bookLook'
import { setBookInfo } from '../../src/core/crew'
import { setLanguage } from '../../src/core/language'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { coverSpots, titlePlaces } from '../../src/core/layout/coverLayout'
import { applyStyle, setCoverColor, setCoverDesign, setTitlePlace } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Box, type CoverDesign, type Element, type FontId, type Page, type StyleId } from '../../src/core/model'
import { History, moveElement, setPrintMargins, updateElement } from '../../src/core/ops'
import { pagesForCopy } from '../../src/core/pdf/plan'
import { volumePages } from '../../src/core/pdf/volumes'
import { layoutText } from '../../src/core/pdf/text'
import { fromJson, toJson } from '../../src/core/serialize'
import { STYLES, coverChoice } from '../../src/core/styles'
import { PAGE_PRESETS, mmToPt } from '../../src/core/units'
import { FONT_FILES } from '../../src/platform/exportDeps'

type TextEl = Extract<Element, { type: 'text' }>
const OLD: CoverDesign[] = ['kraft', 'cloth', 'photo', 'illustrated']
const NEW: CoverDesign[] = ['plain', 'split', 'framed', 'window', 'collage', 'pattern']
const SHORT = 'trip', LONG = 'Three Weeks Across the Himalayas and Back'

const its: MediaItem[] = Array.from({ length: 8 }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 4)}T0${1 + (i % 4)}:00:00`,
  camera: 'cam', orientation: 1, width: 4000, height: 3000,
}))
function built(title: string, patch: Partial<Book> = {}): Book {
  return autoLayout({ ...newBook(title, 'Atish'), photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id), ...patch }, its)
}
const trimOf = (preset: string): Book['trim'] => ({ w: PAGE_PRESETS[preset].w, h: PAGE_PRESETS[preset].h, preset })
const cover = (b: Book): Page => b.pages.find((p) => p.kind === 'cover')!
const textOf = (b: Book, role: string) => cover(b).elements.find((e): e is TextEl => e.type === 'text' && e.role === role)!
const to = (design: CoverDesign) => setCoverDesign(design, { items: its })
const patchText = (role: string, patch: Partial<Element>) => (b: Book): Book => updateElement(cover(b).id, textOf(b, role).id, patch)(b)
const rename = (title: string) => setBookInfo({ title })
const retype = (text: string) => patchText('title', { text })
/** The book as saved by the app before it fitted a renamed title: only the words changed. */
const renamedBefore = (title: string) => (b: Book): Book =>
  ({ ...b, title, pages: b.pages.map((p) => (p.kind === 'cover' ? { ...p, elements: p.elements.map((e) => (e.type === 'text' && e.role === 'title' ? { ...e, text: title } : e)) } : p)) })

const buf = (path: string): ArrayBuffer => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts = Object.fromEntries(Object.entries(FONT_FILES).map(([id, f]) => [id, buf(`public/fonts/${f}`)])) as Record<FontId, ArrayBuffer>
const overlap = (a: Box, b: Box) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6

/** How a book's title and dates are drawn: what is wrong with them, measured with the real fonts. */
function faults(b: Book): string[] {
  const out: string[] = [], drawn: Box[] = []
  const hasDates = !!textOf(b, 'dates'), spots = coverSpots(b, coverChoice(b), hasDates)
  for (const role of hasDates ? ['title', 'dates'] : ['title']) {
    const t = textOf(b, role)
    const { lines } = layoutText(t.text, { primary: fonts[t.font], fallback: fonts.kalam }, t.sizePt, mmToPt(t.box.w), t.align)
    const h = lines.length * t.sizePt * 1.15 * 25.4 / 72
    if (lines.map((l) => l.text.trim()).join(' ') !== t.text) out.push(`${role} broken`)
    if (h > t.box.h + 0.01) out.push(`${role} ${h.toFixed(1)} of ${t.box.h.toFixed(1)} mm`)
    drawn.push({ ...t.box, y: t.box.y + (t.box.h - h) / 2, h })
  }
  if (drawn[1] && overlap(drawn[0], drawn[1])) out.push('title over dates')
  if (drawn.some((d) => overlap(d, spots.copyName) || overlap(d, spots.volume))) out.push('over the lines of an export')
  return out
}
const wordsOf = (b: Book) => ({
  words: ['title', 'dates'].map((r) => { const t = textOf(b, r); return t && { box: Object.values(t.box).map((v) => +v.toFixed(6)), pt: +t.sizePt.toFixed(6), text: t.text } }),
  fitted: b.cover?.fitted,
})

describe('a renamed title', () => {
  const ways = { 'on the Crew screen': rename, 'on the page': retype }
  for (const [way, edit] of Object.entries(ways)) for (const preset of Object.keys(PAGE_PRESETS)) {
    it(`${way}, ${preset}: is as if built so, on every design and title place, in one undo step`, () => {
      for (const [from, now] of [[SHORT, LONG], [LONG, SHORT]]) {
        const b0 = built(from, { trim: trimOf(preset) }), want0 = built(now, { trim: trimOf(preset) })
        for (const d of [...OLD, ...NEW]) for (const place of titlePlaces(d)) {
          const at = `${d} ${place} ${from}`
          const before = setTitlePlace(place)(to(d)(b0))
          const h = new History(before)
          h.apply(edit(now))
          if (OLD.includes(d) && place === 'top') {
            // As it always was: the words, and nothing else.
            expect(textOf(h.current, 'title'), at).toEqual({ ...textOf(before, 'title'), text: now })
            expect(h.current.cover, at).toBe(before.cover)
          } else {
            expect(wordsOf(h.current), at).toEqual(wordsOf(setTitlePlace(place)(to(d)(want0))))
            expect(faults(h.current), at).toEqual([])
          }
          h.undo()
          expect(h.current, at).toBe(before)
        }
      }
    })
  }

  it('fits in every style, letter by letter, and comes back to where it was', () => {
    for (const theme of Object.keys(STYLES) as StyleId[]) for (const d of NEW) {
      const start = to(d)(built(SHORT, { theme, trim: trimOf('A5-landscape') }))
      let b = start
      for (let n = 1; n <= LONG.length; n++) b = rename(LONG.slice(0, n))(b)
      expect(faults(b), `${theme} ${d}`).toEqual([])
      for (let n = LONG.length; n >= 0; n--) b = rename(LONG.slice(0, n))(b)
      expect(wordsOf(rename(SHORT)(b)), `${theme} ${d}`).toEqual(wordsOf(start))
    }
  })

  it('fits in a font the owner chose', () => {
    for (const theme of Object.keys(STYLES) as StyleId[]) for (const font of Object.keys(FONT_FILES) as FontId[]) for (const d of NEW) {
      const b = patchText('title', { font })(to(d)(built(SHORT, { theme })))
      for (const edit of [rename, retype]) {
        expect(faults(edit(LONG)(b)), `${theme} ${font} ${d}`).toEqual([])
        expect(textOf(edit(LONG)(b), 'title').font).toBe(font)
      }
    }
  })

  it('stays as it is when the owner sized, moved or widened it', () => {
    for (const d of [...NEW, 'photo'] as const) for (const start of [SHORT, LONG]) {
      const b = setTitlePlace(d === 'photo' ? 'middle' : titlePlaces(d)[0])(to(d)(built(start)))
      const t = textOf(b, 'title'), box = t.box
      for (const own of [
        patchText('title', { sizePt: 31 })(b), moveElement(cover(b).id, t.id, 0, 1)(b), moveElement(cover(b).id, t.id, -2, 0)(b),
        patchText('title', { box: { ...box, w: box.w + 6 } })(b), patchText('title', { box: { ...box, x: box.x - 3, w: box.w + 6 } })(b), patchText('title', { box: { ...box, h: box.h + 4 } })(b),
      ]) for (const edit of [rename, retype]) for (const text of [SHORT + 's', LONG + '!']) {
        const out = edit(text)(own)
        expect(textOf(out, 'title')).toEqual({ ...textOf(own, 'title'), text })
        expect(out.cover).toBe(own.cover)
      }
    }
  })

  it('stays where it is when the dates were deleted, and fits there', () => {
    for (const d of NEW) {
      const whole = to(d)(built(SHORT)), b = { ...whole, pages: whole.pages.map((p) => ({ ...p, elements: p.elements.filter((e) => !(e.type === 'text' && e.role === 'dates')) })) }
      expect(to(d)(b)).toBe(b)
      const out = rename(LONG)(b)
      expect(faults(out)).toEqual([])
      expect(textOf(out, 'title').box.y).toBe(textOf(b, 'title').box.y)
      expect(textOf(out, 'title').sizePt).toBeCloseTo(textOf(rename(LONG)(whole), 'title').sizePt)
    }
  })

  it('fits on the page it was laid out for when the margins have changed since', () => {
    for (const d of NEW) {
      const b = to(d)(built(SHORT)), wide = setPrintMargins({ safe: b.safe + 6, gutterSafe: b.gutterSafe + 4 })(b)
      const out = rename(LONG)(fromJson(toJson(setPrintMargins({ safe: b.safe + 2 })(wide))))
      expect(textOf(out, 'title')).toEqual(textOf(rename(LONG)(b), 'title'))
      // Laid out anew it keeps to the new margins.
      const next = to(d === 'plain' ? 'split' : 'plain')(out)
      expect(faults(next)).toEqual([])
      expect(faults(rename(SHORT)(next))).toEqual([])
      expect(next.cover).not.toHaveProperty('wordsOn')
    }
    // Also a cover of an older book, before its design is changed.
    const old = setPrintMargins({ safe: 20 })(built(LONG))
    for (const d of NEW) expect(faults(to(d)(old)), d).toEqual([])
  })

  it('leaves the crew page\'s own title alone', () => {
    const b = to('plain')(built(SHORT)), crew = b.pages.find((p) => p.kind === 'crew')!
    const el = crew.elements.find((e): e is TextEl => e.type === 'text' && e.role === 'title')!
    const out = updateElement(crew.id, el.id, { text: LONG })(b)
    expect(out.pages.find((p) => p.id === crew.id)!.elements.find((e) => e.id === el.id)).toEqual({ ...el, text: LONG })
    expect(cover(out)).toBe(cover(b))
  })
})

describe('a book saved with its title over the dates', () => {
  it('is put right when its design is chosen again, once', () => {
    for (const [from, now] of [[SHORT, LONG], [LONG, SHORT]]) for (const theme of Object.keys(STYLES) as StyleId[]) for (const d of [...OLD, ...NEW]) for (const place of titlePlaces(d)) {
      const good = setTitlePlace(place)(to(d)(built(from, { theme })))
      expect(to(d)(good)).toBe(good)
      const bad = fromJson(toJson(renamedBefore(now)(good))), h = new History(bad)
      h.apply(to(d))
      if (OLD.includes(d) && place === 'top') expect(h.current).toBe(bad)
      else {
        expect(wordsOf(h.current), `${theme} ${d} ${place} ${from}`).toEqual(wordsOf(rename(now)(good)))
        expect(faults(h.current)).toEqual([])
        // Nothing else moves.
        expect(cover(h.current).elements.filter((e) => e.type !== 'text')).toEqual(cover(bad).elements.filter((e) => e.type !== 'text'))
      }
      expect(to(d)(h.current)).toBe(h.current)
    }
  })
  it('but not a title the owner placed', () => {
    const b = to('plain')(built(SHORT)), own = renamedBefore(LONG)(moveElement(cover(b).id, textOf(b, 'title').id, 0, -20)(b))
    expect(to('plain')(own)).toBe(own)
  })
})

describe('the dates and other changes of the words', () => {
  const LONG_DATES = 'From the fifth of November until the sixth of November 2024, and a few days more after that in the mountains'
  it('edited dates are fitted, both ways, and the owner\'s size stays', () => {
    for (const preset of ['8in', 'A4', 'A4-landscape']) for (const d of NEW) {
      const b = to(d)(built(SHORT, { trim: trimOf(preset) }))
      const long = patchText('dates', { text: LONG_DATES })(b)
      expect(faults(long), d).toEqual([])
      expect(textOf(long, 'dates').sizePt).toBeLessThan(textOf(b, 'dates').sizePt)
      const back = patchText('dates', { text: textOf(b, 'dates').text })(long)
      expect(wordsOf(back)).toEqual(wordsOf(b))
      const own = patchText('dates', { sizePt: 13 })(b)
      expect(textOf(patchText('dates', { text: LONG_DATES })(own), 'dates').sizePt).toBe(13)
    }
  })
  it('another language, a style and a look leave them as a fresh choice of the design would', () => {
    for (const d of NEW) for (const title of [SHORT, LONG]) {
      const b = to(d)(built(title, { trim: trimOf('A5') }))
      for (const lang of ['de', 'hi', 'fr'] as const) expect(faults(setLanguage(lang)(b)), `${d} ${lang}`).toEqual([])
      for (const theme of ['vintage', 'scrapbook', 'minimal'] as const) {
        // The styles' own covers are the old ones with the title at the top, never fitted: with this design chosen again.
        expect(faults(to(d)(applyStyle(theme)(b))), `${d} ${theme}`).toEqual([])
        const other = to(d)(built('Other', { theme, lang: 'de' }))
        const out = applyLook(lookOf(other, its), { pageSize: false, items: its })(b)
        expect(faults(out), `${d} ${theme} look`).toEqual([])
        expect(textOf(out, 'title').text).toBe(title)
        expect(to(d)(out)).toBe(out)
      }
    }
  })
  it('a wording and a size given together stay as given', () => {
    const b = to('plain')(built(SHORT))
    expect(textOf(patchText('title', { text: LONG, sizePt: 20 })(b), 'title')).toMatchObject({ text: LONG, sizePt: 20, box: textOf(b, 'title').box })
  })
  it('the colour still changes nothing but the paper and the words\' colour', () => {
    const b = to('plain')(built(LONG)), out = setCoverColor('#b5d3e2')(b)
    expect(wordsOf(out)).toEqual(wordsOf(b))
  })
})

describe('the lines an export adds, after a change of the margins', () => {
  const asha = { id: 'a', name: 'Asha', coverPhotoId: 'p3' }
  /** The front of the second volume of a friend's copy, with the name and the volume line. */
  const exported = (b: Book): Page => volumePages(b, pagesForCopy(b, asha), 2)[1][0]
  /** The words of a cover as drawn with the real fonts, each as wide as its longest line. */
  function drawn(page: Page): { role: string; box: Box }[] {
    return page.elements.filter((e): e is TextEl => e.type === 'text').map((t) => {
      const { lines } = layoutText(t.text, { primary: fonts[t.font], fallback: fonts.kalam }, t.sizePt, mmToPt(t.box.w), t.align)
      const w = Math.max(...lines.map((l) => l.width)) * 25.4 / 72, h = lines.length * t.sizePt * 1.15 * 25.4 / 72
      return { role: t.role ?? 'volume', box: { x: t.box.x + (t.box.w - w) / 2, y: t.box.y + (t.box.h - h) / 2, w, h } }
    })
  }
  const clashes = (page: Page): string[] => {
    const words = drawn(page)
    expect(words.map((w) => w.role).sort()).toEqual(['copy-name', 'dates', 'title', 'volume'])
    return words.flatMap((a, i) => words.slice(i + 1).filter((z) => overlap(a.box, z.box)).map((z) => `${a.role} over ${z.role}`))
  }
  const fronts = (b: Book): [string, Book][] => [
    ...NEW.map((d): [string, Book] => [d, to(d)(b)]), ...(['kraft', 'photo'] as const).map((d): [string, Book] => [`${d} bottom`, setTitlePlace('bottom')(to(d)(b))]),
  ]

  it('stay clear of the title and the dates, in every style, page size and margin', () => {
    const bad: string[] = []
    for (const theme of Object.keys(STYLES) as StyleId[]) for (const preset of Object.keys(PAGE_PRESETS)) for (const [name, b] of fronts(built('Rajasthan', { theme, trim: trimOf(preset) }))) {
      for (const m of [...[5, 8, 10, 12, 15].map((safe) => ({ safe })), { bleed: 0 }, { bleed: 8 }, { gutterSafe: 5 }, { gutterSafe: 30 }, { safe: 12, bleed: 5, gutterSafe: 25 }]) {
        for (const c of clashes(exported(setPrintMargins(m)(b)))) bad.push(`${theme} ${preset} ${name} ${JSON.stringify(m)}: ${c}`)
      }
    }
    expect(bad).toEqual([])
  }, 60_000)

  it('keep their places when the owner moved the title, and follow the new margins once the cover is laid out on them', () => {
    const lines = (b: Book) => exported(b).elements.filter((e): e is TextEl => e.type === 'text' && e.role !== 'title' && e.role !== 'dates').map((e) => e.box)
    for (const [name, b] of fronts(built('Rajasthan'))) {
      const wide = setPrintMargins({ safe: 12 })(b), moved = moveElement(cover(wide).id, textOf(wide, 'title').id, 3, -8)(wide)
      expect(lines(moved), name).toEqual(lines(b))
      const anew = setTitlePlace('bottom')(setTitlePlace('top')(wide))
      expect(clashes(exported(anew)), name).toEqual([])
      expect(lines(anew)[0], name).toEqual(coverSpots(wide, coverChoice(anew), true).copyName)
    }
    // The old designs with the title at the top are as they were: the name by the book's margins now.
    const top = built('Rajasthan'), wide = setPrintMargins({ safe: 12 })(top)
    expect(lines(wide)[0]).toEqual(coverSpots(wide, { design: 'kraft' }, true).copyName)
  })
})
