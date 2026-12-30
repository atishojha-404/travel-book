// A text box's own look (bold, italic, even edges) and the book's page numbers: what they mean, how they are saved and
// changed, and that the app's words made bold are still fitted, and never taken for untouched ones.
import { describe, expect, it } from 'vitest'
import { applyLook, lookOf } from '../../src/core/bookLook'
import { applyCrew, setBookInfo } from '../../src/core/crew'
import { readsAsIs } from '../../src/core/layout/addedLines'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { backParts } from '../../src/core/layout/backCover'
import { fitBlurb } from '../../src/core/layout/backPlaces'
import { coverTextPt, textWidthMm, titleBox } from '../../src/core/layout/coverLayout'
import { estimateTextHeightMm } from '../../src/core/layout/diary'
import { setBackDesign, setCoverDesign } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { newBook, type BackPart, type Book, type CoverDesign, type Element, type FontId, type Page } from '../../src/core/model'
import { History, setPageNumbers, setTextLook, updateElement } from '../../src/core/ops'
import { finishAnswer } from '../../src/core/prompts'
import { fromJson, sameBook, toJson } from '../../src/core/serialize'
import { coverChoice } from '../../src/core/styles'
import { BOLD_WIDER, OUTLINE_EM, SLANT, boldKind, justifies, widerBy } from '../../src/core/textLook'
import { safeBox } from '../../src/core/units'

type TextEl = Extract<Element, { type: 'text' }>
const el = (patch: Partial<TextEl> = {}): TextEl =>
  ({ id: 't', type: 'text', box: { x: 20, y: 20, w: 80, h: 30 }, rotation: 0, text: 'We walked all day', font: 'nunito', sizePt: 14, color: '#000000', align: 'left', ...patch })
const bookWith = (...els: Element[]): Book =>
  ({ ...newBook('Goa 2024', 'Anita'), pages: [{ id: 'p', kind: 'content', background: 'plain', elements: els, day: 1 }] })
const only = (b: Book) => b.pages[0].elements[0] as TextEl
/** Every key of anything in the book whose value is undefined: they would make it look changed. */
function blanks(v: unknown, at = ''): string[] {
  return v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (x === undefined ? [`${at}.${k}`] : blanks(x, `${at}.${k}`))) : []
}

describe('how a look is drawn', () => {
  it('each font has its own kind of bold', () => {
    const want: Record<FontId, string> = {
      caveat: 'weight', nunito: 'weight', playfair: 'weight', kalam: 'weight', amatic: 'none', 'patrick-hand': 'outline', shadows: 'outline', 'special-elite': 'outline',
    }
    for (const [font, kind] of Object.entries(want) as [FontId, string][]) {
      expect(boldKind(font, true), font).toBe(kind)
      expect(boldKind(font), font).toBe('none')
      expect(widerBy({ font, bold: true }), font).toBe(kind === 'weight' ? BOLD_WIDER : 1)
      expect(widerBy({ font }), font).toBe(1)
    }
    expect([OUTLINE_EM, BOLD_WIDER]).toEqual([0.04, 1.08])
    expect(SLANT).toBeCloseTo(0.2493, 4)
  })

  it('edges are evened only where every browser stretches a line alike', () => {
    const is = (text: string, patch: Partial<TextEl> = {}) => justifies(el({ text, justify: true, ...patch }))
    for (const t of ['We walked all day', 'हामी दिनभर हिँड्यौं', 'Мы шли весь день', 'Look ★ at † this 🎒', 'two\nlines', '']) expect(is(t), t).toBe(true)
    for (const t of ['הלכנו כל היום', 'مشينا طوال اليوم', '一日中歩いた', 'きょう', 'カフェ', '우리는 하루 종일', 'เราเดินทั้งวัน', 'ພວກເຮົາ', 'យើង', 'ကျွန်ုပ်', 'ㄅㄆ', 'ꀀꀁ', 'a\tb']) expect(is(t), t).toBe(false)
    expect(is('We walked 東京 all day')).toBe(false)
    expect(is('We walked', { align: 'right' })).toBe(false)
    expect(justifies(el())).toBe(false)
  })
})

describe('setTextLook', () => {
  it('writes and removes each key, one undo step each, and touches nothing else', () => {
    const b = bookWith(el({ noteBy: 'c1', said: { key: 'until' } }), el({ id: 'other' }))
    const h = new History(b)
    h.apply(setTextLook('p', 't', { bold: true }))
    h.apply(setTextLook('p', 't', { italic: true }))
    h.apply(setTextLook('p', 't', { align: 'justify' }))
    expect(only(h.current)).toEqual({ ...only(b), bold: true, italic: true, justify: true })
    expect(h.current.pages[0].elements[1]).toBe(b.pages[0].elements[1])
    h.apply(setTextLook('p', 't', { bold: false }))
    h.apply(setTextLook('p', 't', { italic: false }))
    h.apply(setTextLook('p', 't', { align: 'left' }))
    expect(Object.keys(only(h.current)).sort()).toEqual(Object.keys(only(b)).sort())
    expect(only(h.current)).toEqual(only(b))
    for (let i = 0; i < 6; i++) h.undo()
    expect(h.current).toBe(b)
  })

  it('even edges go with left, and another alignment ends them', () => {
    const even = setTextLook('p', 't', { align: 'justify' })(bookWith(el({ align: 'right' })))
    expect(only(even)).toEqual(el({ justify: true }))
    for (const align of ['left', 'center', 'right'] as const) {
      const out = only(setTextLook('p', 't', { align })(even))
      expect(out).toEqual(el({ align }))
      expect('justify' in out).toBe(false)
    }
    expect(only(setTextLook('p', 't', { bold: true })(even)).justify).toBe(true)
  })

  it('gives back the same book when nothing changes', () => {
    const plain = bookWith(el(), { id: 's', type: 'sticker', box: el().box, rotation: 0, stickerId: 'tw:1f3d4' }), styled = bookWith(el({ bold: true, italic: true, justify: true }))
    for (const look of [{}, { bold: false }, { italic: false }, { align: 'left' }, { bold: undefined }] as const) expect(setTextLook('p', 't', look)(plain)).toBe(plain)
    for (const look of [{}, { bold: true }, { italic: true }, { align: 'justify' }] as const) expect(setTextLook('p', 't', look)(styled)).toBe(styled)
    expect(setTextLook('p', 's', { bold: true })(plain)).toBe(plain)
    expect(setTextLook('p', 'gone', { bold: true })(plain)).toBe(plain)
    expect(setTextLook('gone', 't', { bold: true })(plain)).toBe(plain)
  })
})

describe('setPageNumbers', () => {
  it('sets the key, removes it, and leaves the book alone when nothing changes', () => {
    const b = bookWith(el()), on = setPageNumbers(true)(b)
    expect(on).toEqual({ ...b, pageNumbers: true })
    expect('pageNumbers' in setPageNumbers(false)(on)).toBe(false)
    expect(setPageNumbers(true)(on)).toBe(on)
    expect(setPageNumbers(false)(b)).toBe(b)
  })
})

describe('what is saved', () => {
  it('comes back as it was, with no blank keys', () => {
    const b = setPageNumbers(true)(bookWith(el({ bold: true, italic: true, justify: true }), el({ id: 'u' })))
    expect(fromJson(toJson(b))).toEqual(b)
    expect(blanks(fromJson(toJson(b)))).toEqual([])
    expect(sameBook(b, setPageNumbers(false)(b))).toBe(false)
    expect(sameBook(b, setTextLook('p', 't', { bold: false })(b))).toBe(false)
  })
  it('a value that is not true is dropped, and so are even edges beside another alignment', () => {
    const read = (patch: object) => only(fromJson(JSON.stringify({ ...JSON.parse(toJson(bookWith(el()))), pages: [{ ...bookWith().pages[0], elements: [{ ...el(), ...patch }] }] })))
    for (const bad of [false, 'yes', 1, null, {}]) expect(read({ bold: bad, italic: bad, justify: bad })).toEqual(el())
    expect(read({ align: 'right', justify: true, bold: true })).toEqual(el({ align: 'right', bold: true }))
    for (const bad of [false, 'yes', 1, null]) expect('pageNumbers' in fromJson(JSON.stringify({ ...JSON.parse(toJson(bookWith(el()))), pageNumbers: bad }))).toBe(false)
  })
  it('a book without them is written byte for byte as before', () => {
    const text = toJson(bookWith(el()))
    expect(toJson(fromJson(text))).toBe(text)
    expect(text).not.toMatch(/bold|italic|justify|pageNumbers/)
    const off = setPageNumbers(false)(setPageNumbers(true)(setTextLook('p', 't', { bold: false, align: 'left' })(setTextLook('p', 't', { bold: true, align: 'justify' })(bookWith(el())))))
    expect(toJson(off)).toBe(text)
  })
})

// ---- Whole books ---------------------------------------------------------------------------------

const its: MediaItem[] = Array.from({ length: 12 }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 4)}T0${1 + (i % 4)}:00:00`,
  camera: 'cam', orientation: 1, width: 4000, height: 3000,
}))
const built = (title = 'Goa 2024', patch: Partial<Book> = {}): Book =>
  autoLayout({ ...newBook(title, 'Anita'), photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id), ...patch }, its)
const pageOf = (b: Book, kind: Page['kind']) => b.pages.find((p) => p.kind === kind)!
const byId = (b: Book, id: string) => b.pages.flatMap((p) => p.elements).find((e): e is TextEl => e.id === id && e.type === 'text')
const styled = (b: Book, id: string, look: Parameters<typeof setTextLook>[2]) => setTextLook(b.pages.find((p) => p.elements.some((e) => e.id === id))!.id, id, look)(b)
const backLine = (b: Book, key: string) => pageOf(b, 'back').elements.find((e): e is TextEl => e.type === 'text' && (key === 'year' ? /^\d{4}$/.test(e.text) : e.said?.key === key))!
const LOOKS = [{ bold: true }, { italic: true }, { align: 'justify' }] as const
const NEW: CoverDesign[] = ['plain', 'split', 'framed', 'window', 'collage', 'pattern']

describe('a line of the back with a look of its own', () => {
  const PARTS: [string, BackPart][] = [['until', 'until'], ['facts', 'facts'], ['madeWith', 'made'], ['blurb', 'blurb'], ['year', 'barcode']]
  it('is the owner\'s: a look with its part off leaves it, a plain one goes', () => {
    const from = setBackDesign('plain', its)(built())
    const bare = { ...from, backCover: { ...from.backCover!, off: [...new Set(PARTS.map(([, p]) => p))] } }
    const look = { ...lookOf(bare, its) }
    look.back = { ...look.back!, off: bare.backCover.off }
    for (const [key, part] of PARTS) for (const change of LOOKS) {
      const id = backLine(from, key).id
      const apply = applyLook(look, { pageSize: false, items: its })
      expect(byId(apply(from), id), key).toBeUndefined()
      const out = apply(styled(from, id, change)), kept = byId(out, id)
      expect(kept, `${key} ${JSON.stringify(change)}`).toMatchObject('align' in change ? { justify: true } : change)
      expect(backParts(out, its)[part].on, key).toBe(true)
    }
  })

  it('stays with a design that has no room for it', () => {
    // A wide, low page has no room for the facts above a picture, nor beside a long closing line for "Made with".
    const low = built('Goa 2024', { trim: { w: 200, h: 105, preset: 'custom' } })
    const start = setBackDesign('plain', its)(updateElement(pageOf(low, 'back').id, backLine(low, 'until').id, { text: 'Until we all meet again by the sea '.repeat(4).trim() })(setBackDesign('plain', its)(low)))
    const id = backLine(low, 'madeWith').id
    for (const [b, line, design] of [[start, id, 'split'], [setBackDesign('plain', its)(low), backLine(low, 'facts').id, 'illustrated']] as const) {
      const to = setBackDesign(design, its)
      expect(byId(b, line)).toBeDefined()
      expect(byId(to(b), line)).toBeUndefined()
      for (const change of LOOKS) expect(byId(to(styled(b, line, change)), line)).toEqual(expect.objectContaining({ text: byId(b, line)!.text }))
    }
  })
})

describe('the app\'s words made bold', () => {
  const LONG = 'Three Weeks Across the Himalayas and Back'
  const titleOf = (b: Book) => pageOf(b, 'cover').elements.find((e): e is TextEl => e.type === 'text' && e.role === 'title')!
  const want = (b: Book, bold?: true) => {
    const e = titleOf(b), c = coverChoice(b)
    return { sizePt: coverTextPt(b, c, true, 'title', e.text, e.font, bold), box: titleBox(b, c, true, e.text, e.font, bold) }
  }
  const at = (b: Book) => { const { sizePt, box } = titleOf(b); return { sizePt, box } }

  it('a long title is refitted to a new name, for its own width, and back again once plain', () => {
    let smaller = 0
    for (const d of NEW) {
      const b = setCoverDesign(d, { items: its })(built(LONG)), bold = styled(b, titleOf(b).id, { bold: true })
      // Bold itself moves and resizes nothing.
      expect(at(bold), d).toEqual(at(b))
      const named = setBookInfo({ title: `${LONG} Again` })(bold)
      expect(at(named), d).toEqual(want(named, true))
      if (want(named, true).sizePt < want(named).sizePt) smaller++
      expect(at(setBookInfo({ title: 'Trip' })(named)), d).toEqual(want(setBookInfo({ title: 'Trip' })(named), true))
      // Made plain again, the size and place given to it bold are still the app's.
      const plain = styled(named, titleOf(named).id, { bold: false })
      expect(at(plain), d).toEqual(at(named))
      expect(at(setBookInfo({ title: LONG })(plain)), d).toEqual(want(setBookInfo({ title: LONG })(plain)))
      expect(at(fromJson(toJson(named)))).toEqual(at(named))
      expect(blanks(named)).toEqual([])
    }
    expect(smaller).toBeGreaterThan(0)
  })

  it('a size of the owner\'s stays', () => {
    const b = setCoverDesign('plain', { items: its })(built(LONG)), t = titleOf(b)
    const own = updateElement(pageOf(b, 'cover').id, t.id, { sizePt: 13, bold: true })(b)
    expect(titleOf(setBookInfo({ title: 'Trip' })(own)).sizePt).toBe(13)
  })

  it('an outlined title is as wide as a plain one', () => {
    const b = setCoverDesign('plain', { items: its })(built(LONG)), c = coverChoice(b)
    expect(coverTextPt(b, c, true, 'title', LONG, 'patrick-hand', true)).toBe(coverTextPt(b, c, true, 'title', LONG, 'patrick-hand'))
    expect(coverTextPt(b, c, true, 'title', LONG, 'amatic', true)).toBe(coverTextPt(b, c, true, 'title', LONG, 'amatic'))
  })

  it('a bold line of the back moves with the designs, and still does once plain', () => {
    // Vintage's lines are in another font than Diary's: theirs is outlined, which is no wider.
    for (const theme of ['diary', 'vintage'] as const) for (const key of ['until', 'facts', 'madeWith', 'blurb']) {
      const start = setBackDesign('plain', its)(built('Goa 2024', { theme })), id = backLine(start, key).id
      const b = styled(start, id, { bold: true })
      expect({ ...byId(b, id), bold: undefined }).toEqual({ ...byId(start, id), bold: undefined })
      const through = (x: Book) => (['split', 'illustrated', 'framed', 'plain'] as const).reduce((y, d) => setBackDesign(d, its)(y), x)
      const moved = setBackDesign('split', its)(b)
      expect(byId(moved, id)!.box, `${theme} ${key}`).not.toEqual(byId(b, id)!.box)
      const home = through(b), round = through(home)
      expect(byId(round, id), `${theme} ${key}`).toEqual(byId(home, id))
      const wide = widerBy(byId(home, id)!) > 1
      if (key === 'until') expect(byId(home, id)!.box.w > byId(start, id)!.box.w + 0.1, theme).toBe(wide)
      const plain = through(styled(home, id, { bold: false }))
      expect(byId(plain, id)!.box, `${theme} ${key}`).toEqual(byId(start, id)!.box)
      expect(byId(plain, id)!.sizePt, `${theme} ${key}`).toBeCloseTo(byId(start, id)!.sizePt)
      expect(blanks(home)).toEqual([])
    }
  })

  it('a bold blurb is fitted for its width after a crew change, and is still the app\'s once plain', () => {
    const names = (n: number) => ['Asha', 'Ben', 'Chitra'].slice(0, n).map((name, i) => ({ id: `c${i}`, name }))
    let taller = 0
    for (let w = 130; w <= 200; w += 5) {
      const start = built('Goa 2024', { crew: names(1), trim: { w, h: 200, preset: 'custom' } }), id = backLine(start, 'blurb').id
      const out = applyCrew(names(3))(styled(start, id, { bold: true })), alone = applyCrew(names(3))(start)
      expect(byId(out, id)!.text).toBe(byId(alone, id)!.text)
      expect(byId(out, id)!.text).not.toBe(byId(start, id)!.text)
      if (byId(out, id)!.box.h > byId(alone, id)!.box.h + 0.1) taller++
      for (const look of [{ bold: false }, { bold: true }]) {
        const next = setBackDesign('split', its)(styled(out, id, look))
        expect(byId(next, id)!.box, `${w}`).toEqual(byId(setBackDesign('split', its)(alone), id)!.box)
      }
    }
    expect(taller).toBeGreaterThan(0)
  })

  it('a line an export adds keeps clear of the wider letters of a bold title', () => {
    const title = el({ role: 'title', font: 'caveat', text: 'Goa 2024', sizePt: 40, box: { x: 20, y: 20, w: 150, h: 20 } }), wide = textWidthMm(title.text, title.font, title.sizePt)
    const line = el({ id: 'n', role: 'copy-name', font: 'caveat', text: 'Asha', box: { x: 20 + wide * 1.03, y: 20, w: 5, h: 20 } })
    const reads = (t: TextEl) => { const page: Page = { id: 'c', kind: 'cover', background: 'plain', elements: [t] }; return readsAsIs({ ...newBook('Goa 2024', 'Anita'), pages: [page] }, page, line) }
    expect([reads(title), reads({ ...title, bold: true }), reads({ ...title, bold: true, font: 'shadows' })]).toEqual([true, false, reads({ ...title, font: 'shadows' })])
  })

  it('a blurb takes the lines its wider letters need', () => {
    const t = 'word '.repeat(60).trim()
    const plain = fitBlurb(t, 1, 100, 0, 200, 1), bold = fitBlurb(t, 1, 100, 0, 200, 1, BOLD_WIDER)
    expect(bold.pt).toBe(plain.pt)
    expect(bold.h).toBe(estimateTextHeightMm(t, bold.pt, 100, 0.5 * BOLD_WIDER))
    expect(bold.h).toBeGreaterThan(plain.h)
  })

  it('an answer has the height its wider letters need', () => {
    const answer = 'word '.repeat(150).trim(), base = newBook('Goa 2024', 'Anita')
    const s = safeBox(base, 'right')
    const page = (patch: Partial<TextEl>): Book => ({ ...base, pages: [{ id: 'p', kind: 'content', background: 'plain', day: 1, elements: [el({ id: 'a', role: 'prompt-answer', block: 'b', font: 'kalam', text: '', ...patch })] }] })
    const done = (patch: Partial<TextEl>) => finishAnswer('p', 'a', answer)(page(patch)).pages[0].elements[0] as TextEl
    const plain = done({}), bold = done({ bold: true })
    expect(plain.box.h).toBe(estimateTextHeightMm(answer, plain.sizePt, s.w))
    expect(bold.box.h).toBe(estimateTextHeightMm(answer, bold.sizePt, s.w, 0.5 * BOLD_WIDER))
    expect(bold.box.h).toBeGreaterThan(plain.box.h)
    expect(bold.bold).toBe(true)
    expect(done({ bold: true, font: 'patrick-hand' }).box.h).toBe(plain.box.h)
  })

  it('a long bold answer is split so that no part runs off its page', () => {
    const answer = 'word '.repeat(1500).trim(), base = newBook('Goa 2024', 'Anita')
    const b: Book = { ...base, pages: [{ id: 'p', kind: 'content', background: 'plain', day: 1, elements: [el({ id: 'a', role: 'prompt-answer', block: 'b', font: 'kalam', text: '', bold: true })] }] }
    const pages = finishAnswer('p', 'a', answer)(b).pages, parts = pages.flatMap((p) => p.elements) as TextEl[]
    expect(pages.length).toBeGreaterThan(1)
    expect(parts.map((e) => e.text).join(' ').split(/\s+/)).toHaveLength(1500)
    for (const e of parts) {
      expect(e.bold).toBe(true)
      expect(e.box.h).toBeLessThanOrEqual(safeBox(b, 'right').h + 1e-6)
      expect(e.box.h).toBeGreaterThanOrEqual(estimateTextHeightMm(e.text, e.sizePt, e.box.w, 0.5 * BOLD_WIDER) - 1e-6)
    }
  })
})
