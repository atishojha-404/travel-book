// Whole diary parts laid onto a day's writing pages: sizes, running on, editing later, and the words staying on the page.
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { describe, expect, test } from 'vitest'
import { addFriendNotes } from '../../src/core/friendNotes'
import { estimateTextHeightMm } from '../../src/core/layout/diary'
import { graphemes, isEmoji } from '../../src/core/graphemes'
import { startsPair } from '../../src/core/layout/panorama'
import { pageSide } from '../../src/core/layout/spreads'
import { newBook, type Book, type Element, type FontId, type Page, type StyleId } from '../../src/core/model'
import { layoutText } from '../../src/core/pdf/text'
import { addPrompt, addWriting, finishAnswer, relayWriting, writingPagesOf, writtenAnswers } from '../../src/core/prompts'
import { fromJson, toJson } from '../../src/core/serialize'
import { LINE_HEIGHT, PT_TO_MM } from '../../src/core/style'
import { STYLES } from '../../src/core/styles'
import { mmToPt, safeBox } from '../../src/core/units'
import { breakParts } from '../../src/core/wordParts'
import { guess, type Measure } from '../../src/core/writingFit'

type TextEl = Extract<Element, { type: 'text' }>
const THEMES: StyleId[] = ['diary', 'minimal', 'vintage', 'scrapbook']

const photo = (id: string, panorama?: { id: string; half: 'left' | 'right' }): Element =>
  ({ id, type: 'photo', photoId: 'p1', box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', ...(panorama ? { panorama } : {}) }) as Element
const pg = (id: string, kind: Page['kind'], day?: number, elements: Element[] = []): Page =>
  ({ id, kind, background: kind === 'notes' ? 'lined' : 'plain', elements, ...(day !== undefined ? { day } : {}) })

/** cover, crew, dedication, days 1-3, blank notes pages, back: 8 pages. */
function book(over: Partial<Book> = {}, pages?: Page[]): Book {
  return {
    ...newBook('Nepal', 'Anita'),
    pages: pages ?? [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'),
      pg('d1', 'content', 1, [photo('e1')]), pg('d2', 'content', 2, [photo('e2')]), pg('d3', 'content', 3, [photo('e3')]),
      pg('n1', 'notes'), pg('back', 'back')],
    ...over,
  }
}
const isWriting = (e: Element): e is TextEl => e.type === 'text' && (e.role === 'prompt' || e.role === 'prompt-answer')
const written = (p: Page) => p.elements.filter(isWriting).sort((a, b) => a.box.y - b.box.y)
const answersOn = (p: Page) => written(p).filter((e) => e.role === 'prompt-answer')
const area = (b: Book, p: Page) => safeBox(b, pageSide(b.pages.indexOf(p)))
const wordsIn = (s: string) => s.split(/\s+/).filter(Boolean)
const allWords = (b: Book, day: number) => writingPagesOf(b, day).flatMap((p) => written(p).flatMap((e) => wordsIn(e.text)))
const ids = (n: string) => ({ block: `b${n}`, prompt: `p${n}`, answer: `a${n}` })
const onlyLine = (b: Book) => (pt: number) => estimateTextHeightMm('x', pt, safeBox(b, 'right').w)
const SAY = 'We left the village before the sun was up and walked slowly down to the river, where the first of many long bridges swung in the wind. '
const say = (n: number) => SAY.repeat(Math.ceil(n / SAY.length)).slice(0, n).trim()

/** Every writing box is inside the safe area and none lies over another; the book still opens as it is. */
function sound(b: Book) {
  expect(b.pages.length % 4).toBe(0)
  expect(b.pages.at(-1)!.kind).toBe('back')
  for (const p of b.pages) {
    const s = area(b, p)
    let y = s.y - 1e-6
    for (const e of written(p)) {
      expect(e.box.x).toBeCloseTo(s.x)
      expect(e.box.w).toBeCloseTo(s.w)
      expect(e.box.y).toBeGreaterThanOrEqual(y)
      y = e.box.y + e.box.h - 1e-6
      if (e.role === 'prompt-answer') expect(e.text.trim()).not.toBe('')
    }
    expect(y).toBeLessThanOrEqual(s.y + s.h + 1e-6)
  }
}

const file = (n: string) => { const f = readFileSync(`public/fonts/${n}.ttf`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer }
const FONTS: Partial<Record<FontId, ArrayBuffer>> = {
  kalam: file('Kalam-Regular'), nunito: file('Nunito-VariableFont_wght'), 'special-elite': file('SpecialElite-Regular'), 'patrick-hand': file('PatrickHand-Regular'),
}
/** Asian letters and emoji come from the device; here each takes a whole em. */
const device = { width: (t: string) => [...t].length }
const known = new Map<string, ReturnType<typeof layoutText>>()
const laid = (t: string, font: FontId, pt: number, wMm: number) => {
  const key = [font, pt, wMm, t].join('|')
  let l = known.get(key)
  if (!l) known.set(key, l = layoutText(t, { primary: FONTS[font]!, fallback: FONTS.kalam, device }, pt, mmToPt(wMm), 'left'))
  return l
}
/** The PDF's own line breaking as a measure. */
const exact: Measure = {
  lines: (t, el, pt, w) => laid(t, el.font, pt, w).lines.length,
  cut(t, el, pt, w, lines) {
    const all = laid(t.slice(0, lines * 110), el.font, pt, w).lines
    if (all.length <= lines) return t.length
    return all.slice(0, lines).reduce((at, l) => t.indexOf(l.text, at) + l.text.length, 0)
  },
}
/** How tall the words of an element stand in print. */
const real = (e: TextEl) => { const l = laid(e.text, e.font, e.sizePt, e.box.w); return l.lines.length * l.lineHeight * PT_TO_MM }
function printedInside(b: Book) {
  for (const p of b.pages) {
    const s = area(b, p)
    for (const e of written(p)) {
      const h = real(e), mid = e.box.y + e.box.h / 2
      expect(mid - h / 2, e.text.slice(0, 40)).toBeGreaterThanOrEqual(s.y - 0.01)
      expect(mid + h / 2, e.text.slice(0, 40)).toBeLessThanOrEqual(s.y + s.h + 0.01)
    }
  }
}

describe('the guess', () => {
  const el = { font: 'kalam' as const }
  test('counts lines as the estimate always did for ordinary words', () => {
    const m = guess(book())
    for (const t of ['', 'x', 'a\n\nb', say(900), `${'x'.repeat(400)} and more`, 'tea \n walk  on ']) {
      for (const pt of [10, 12, 14]) expect(m.lines(t, el, pt, 150)).toBe(Math.round(estimateTextHeightMm(t, pt, 150) / estimateTextHeightMm('x', pt, 150)))
    }
  })
  test('knows that Asian letters, emoji and words in capitals are wider', () => {
    const m = guess(book())
    expect(m.lines('旅'.repeat(300), el, 12, 150)).toBeGreaterThan(m.lines('a'.repeat(300), el, 12, 150) * 1.7)
    expect(m.lines('😀'.repeat(300), el, 12, 150)).toBeGreaterThan(m.lines('ab'.repeat(300), el, 12, 150))
    expect(m.lines(say(900).toUpperCase(), el, 12, 150)).toBeGreaterThan(m.lines(say(900), el, 12, 150))
  })
  test('cuts at the end of a word, inside one only when it is longer than a line, never inside a visible character', () => {
    const m = guess(book())
    const t = say(3000), n = m.cut(t, el, 12, 150, 5)
    expect(t[n]).toBe(' ')
    expect(m.lines(t.slice(0, n), el, 12, 150)).toBe(5)
    expect(m.lines(t.slice(0, t.indexOf(' ', n + 1)), el, 12, 150)).toBe(6)
    expect(m.cut('short', el, 12, 150, 1)).toBe(5)
    const family = '👨‍👩‍👧', k = m.cut(family.repeat(500), el, 12, 150, 2)
    expect(k % family.length).toBe(0)
    expect(k).toBeGreaterThan(0)
    expect(m.cut('a\n\n\nb', el, 12, 150, 2)).toBeLessThanOrEqual(2)
    expect(m.cut('旅行', el, 12, 0, 1)).toBe(1) // a page with no room still takes a letter
  })
})

describe('where the parts go and how large they are', () => {
  test('a short part gets a page of its own after the day at 14 pt: the faint line, then the words', () => {
    const b0 = book(), b = addWriting([{ day: 1, line: 'Kathmandu to Lukla', text: 'Eggs and tea.' }])(b0)
    const [p, ...more] = writingPagesOf(b, 1)
    expect(more).toHaveLength(0)
    expect(b.pages[b.pages.indexOf(p) - 1].id).toBe('d1')
    const [line, words] = written(p)
    expect(line).toMatchObject({ role: 'prompt', text: 'Kathmandu to Lukla', sizePt: 11, align: 'left', font: STYLES.diary.bodyFont })
    expect(words).toMatchObject({ role: 'prompt-answer', text: 'Eggs and tea.', sizePt: 14, align: 'left', color: STYLES.diary.ink })
    expect(words.block).toBe(line.block)
    expect(words.box.y).toBeCloseTo(line.box.y + line.box.h + 1)
    sound(b)
    expect(toJson(fromJson(toJson(b)))).toBe(toJson(b))
  })

  test('without a title there is no faint line, blank parts add nothing, and a title alone is the words', () => {
    const b = addWriting([{ day: 1, line: '', text: 'Tea.' }, { day: 1, line: '', text: ' \n' }, { day: 1, line: 'Rest day', text: '' }])(book())
    expect(writingPagesOf(b, 1).flatMap(written).map((e) => [e.role, e.text])).toEqual([['prompt-answer', 'Tea.'], ['prompt-answer', 'Rest day']])
    const b0 = book()
    expect(addWriting([])(b0)).toBe(b0)
    expect(addWriting([{ day: 9, line: '', text: 'x' }])(b0)).toBe(b0)
  })

  test('parts of several days go to their own days, in the order they were pasted', () => {
    const b = addWriting([{ day: 2, line: 'B', text: 'two' }, { day: 1, line: 'A', text: 'one' }, { day: 2, line: 'C', text: 'three' }])(book())
    expect(writtenAnswers(b, 1)).toEqual(['one'])
    expect(writtenAnswers(b, 2)).toEqual(['two', 'three'])
    expect(writtenAnswers(b, 3)).toEqual([])
    sound(b)
  })

  test('what is there grows smaller with the new part down to 12 pt', () => {
    let b = addPrompt(1, 'Best thing we ate', ids('1'))(book())
    b = finishAnswer(writingPagesOf(b, 1)[0].id, 'a1', say(700))(b)
    expect(answersOn(writingPagesOf(b, 1)[0])[0].sizePt).toBe(14)
    const seen = new Set<number>()
    for (let n = 100; n < 2600; n += 100) {
      const c = addWriting([{ day: 1, line: 'Later', text: say(n) }])(b), pages = writingPagesOf(c, 1)
      sound(c)
      const sizes = answersOn(pages[0]).map((e) => e.sizePt)
      if (pages.length === 1) {
        expect(new Set(sizes).size).toBe(1)
        seen.add(sizes[0])
      } else {
        // Too much for one page: the old answer is as it was, and all that is new has one size.
        expect(pages[0].elements.slice(0, 2)).toEqual(writingPagesOf(b, 1)[0].elements)
        expect(new Set(pages.flatMap(answersOn).filter((e) => e.id !== 'a1').map((e) => e.sizePt))).toEqual(new Set([12]))
      }
    }
    expect([...seen].sort()).toEqual([12, 13, 14])
  })
})

describe('running on', () => {
  test('a long part fills page after page at 12 pt, its pieces sharing one block', () => {
    const b0 = book(), t = say(14000), b = addWriting([{ day: 1, line: 'Day one', text: t }])(b0)
    const pages = writingPagesOf(b, 1), pieces = pages.flatMap(answersOn)
    expect(pages.length).toBeGreaterThan(3)
    expect(new Set(pieces.map((e) => e.block)).size).toBe(1)
    expect(new Set(pieces.map((e) => e.id)).size).toBe(pieces.length)
    expect(new Set(pieces.map((e) => e.sizePt))).toEqual(new Set([12]))
    expect(pages.flatMap(written).filter((e) => e.role === 'prompt').map((e) => e.text)).toEqual(['Day one'])
    expect(wordsIn(pieces.map((e) => e.text).join(' '))).toEqual(wordsIn(t))
    const line = onlyLine(b0)(12)
    for (const p of pages.slice(0, -1)) { const e = written(p).at(-1)!, s = area(b, p); expect(s.y + s.h - e.box.y - e.box.h).toBeLessThan(line) }
    for (let i = 1; i < pages.length; i++) expect(b.pages.indexOf(pages[i])).toBe(b.pages.indexOf(pages[i - 1]) + 1)
    sound(b)
  })

  test('a part starts at the foot of a page with room for its faint line and four lines, else on the next', () => {
    const b0 = book(), s = safeBox(b0, 'right'), line = onlyLine(b0)
    let ran = 0, waited = 0
    for (let n = 1500; n < 3600; n += 40) {
      const b = addWriting([{ day: 1, line: 'One', text: say(n) }, { day: 1, line: 'Two', text: say(6000) }])(b0)
      const [first, second] = writingPagesOf(b, 1)
      sound(b)
      if (answersOn(first)[0].text !== say(n)) continue
      const end = answersOn(first)[0], room = s.y + s.h - (end.box.y + end.box.h) - 4 - line(9) - 1
      const starts = answersOn(first).length === 2
      expect(starts).toBe(room + 1e-6 >= 4 * line(12))
      if (starts) { ran++; expect(answersOn(first)[1].block).toBe(answersOn(second)[0].block) } else { waited++; expect(written(second)[0].text).toBe('Two') }
    }
    expect(ran).toBeGreaterThan(0)
    expect(waited).toBeGreaterThan(0)
  })

  test('paragraphs do not start a page with blank lines', () => {
    const t = Array.from({ length: 60 }, (_, i) => `Note ${i}. ${say(150)}`).join('\n\n')
    const b = addWriting([{ day: 1, line: '', text: t }])(book())
    for (const e of writingPagesOf(b, 1).flatMap(answersOn)) expect(e.text).toBe(e.text.trimStart())
    expect(allWords(b, 1)).toEqual(wordsIn(t))
    sound(b)
  })
})

describe('editing later', () => {
  const lens = (b: Book) => writingPagesOf(b, 1).map((p) => answersOn(p).reduce((n, e) => n + e.text.length, 0))

  test('a sentence added to a full page goes on to the next piece, not to a page of its own', () => {
    const t = say(14000), b = addWriting([{ day: 1, line: 'Day one', text: t }])(book())
    const page = writingPagesOf(b, 1)[0], a = answersOn(page)[0], more = ' And one more sentence that was forgotten.'
    for (const text of [a.text + more, a.text.trimEnd() + more]) {
      const c = finishAnswer(page.id, a.id, text)(b)
      expect(writingPagesOf(c, 1).length).toBe(writingPagesOf(b, 1).length)
      const pieces = writingPagesOf(c, 1).flatMap(answersOn)
      expect(new Set(pieces.map((e) => e.block)).size).toBe(1)
      expect(new Set(pieces.map((e) => e.sizePt))).toEqual(new Set([12]))
      expect(pieces[0].id).toBe(a.id)
      expect(allWords(c, 1)).toEqual(wordsIn(`Day one ${text} ${t.slice(a.text.length)}`))
      sound(c)
    }
  })

  test('the same after a typed answer, whichever of the two grows', () => {
    let b = addPrompt(1, 'Best thing we ate', ids('1'))(book())
    b = finishAnswer(writingPagesOf(b, 1)[0].id, 'a1', say(600))(b)
    const t = say(9000)
    b = addWriting([{ day: 1, line: 'Walk', text: t }])(b)
    const page = writingPagesOf(b, 1)[0], [typed, piece] = answersOn(page), before = lens(b)
    expect(piece.text.length).toBeGreaterThan(100)
    for (const [el, more] of [[typed, say(300)], [piece, say(100)], [typed, say(2600)]] as const) {
      const c = finishAnswer(page.id, el.id, `${el.text} ${more}`)(b)
      sound(c)
      expect(lens(c).length).toBeLessThanOrEqual(before.length + 1)
      for (const n of lens(c).slice(0, -1)) expect(n).toBeGreaterThan(1000)
      expect(allWords(c, 1).length).toBe(allWords(b, 1).length + wordsIn(more).length)
      expect(allWords(c, 1).join(' ')).toContain(wordsIn(`${el.text} ${more}`).slice(0, 80).join(' '))
    }
  })

  test('a word longer than a line, cut between two pages, is put together again without a space', () => {
    for (const t of ['x'.repeat(9000), '我们早上离开了村子慢慢走到河边'.repeat(300)]) {
      const b = addWriting([{ day: 1, line: '', text: t }])(book())
      const page = writingPagesOf(b, 1)[0], a = answersOn(page)[0]
      const c = finishAnswer(page.id, a.id, `Then ${a.text}`)(b)
      expect(writtenAnswers(c, 1).join('').replace(/^Then /, '')).toBe(t)
      sound(c)
    }
  })

  test('taking words away pulls nothing back and changes no size', () => {
    const b = addWriting([{ day: 1, line: 'Day one', text: say(9000) }])(book())
    const [page, next] = writingPagesOf(b, 1), a = answersOn(page)[0]
    const c = finishAnswer(page.id, a.id, 'Short now.')(b)
    expect(answersOn(writingPagesOf(c, 1)[0])[0]).toMatchObject({ text: 'Short now.', sizePt: 12 })
    expect(writingPagesOf(c, 1)[1].elements).toEqual(next.elements)
  })

  test('words already stored while they were typed are laid out too', () => {
    const b = addWriting([{ day: 1, line: 'One', text: 'Short.' }, { day: 1, line: 'Two', text: 'We slept.' }], exact)(book())
    const page = writingPagesOf(b, 1)[0], a = answersOn(page)[0], text = say(700)
    const live = { ...b, pages: b.pages.map((p) => ({ ...p, elements: p.elements.map((e) => (e.id === a.id ? { ...e, text } as Element : e)) })) }
    expect(finishAnswer(page.id, a.id, text, exact)(live).pages).toEqual(finishAnswer(page.id, a.id, text, exact)(b).pages)
    printedInside(finishAnswer(page.id, a.id, text, exact)(live))
  })

  test('a sentence more at the front runs no paragraphs together, and tears none apart', () => {
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n
    const words = wordsIn(SAY)
    for (let k = 0; k < 40; k++) {
      const between = k % 4 ? '\n\n' : '\n'
      const text = Array.from({ length: 40 }, (_, i) => `P${i}. ${Array.from({ length: 60 + rnd(90) }, () => words[rnd(words.length)]).join(' ')}.`).join(between)
      let b = addWriting([{ day: 1, line: 'Day one', text }])(book())
      for (let n = 0; n < 3; n++) {
        const page = writingPagesOf(b, 1)[0], a = answersOn(page)[0]
        b = finishAnswer(page.id, a.id, `${a.text.slice(0, 4)}We were tired today. ${a.text.slice(4)}`)(b)
      }
      sound(b)
      const paras = writtenAnswers(b, 1).flatMap((t) => t.split(/\n+/)).map((t) => t.trim()).filter(Boolean)
      for (const p of paras) expect(p.lastIndexOf('P'), p).toBeLessThanOrEqual(0)
      // Each paragraph is in one piece, or in two where a page ends within it.
      expect(paras.length).toBeLessThan(40 + writingPagesOf(b, 1).length)
    }
  }, 60_000)

  test('typed answers keep moving on whole, also behind pasted parts', () => {
    let b = addWriting([{ day: 1, line: 'Pasted', text: say(5000) }])(book())
    b = addPrompt(1, 'Who we met', ids('2'))(b)
    const last = writingPagesOf(b, 1).at(-1)!
    expect(last.elements.some((e) => e.id === 'a2')).toBe(true)
    b = finishAnswer(last.id, 'a2', say(2800))(b)
    sound(b)
    const all = writingPagesOf(b, 1).flatMap(written)
    expect(all.filter((e) => e.block === 'b2').map((e) => e.id)).toEqual(['p2', 'a2'])
    expect(allWords(b, 1)).toEqual(wordsIn(`Pasted ${say(5000)} Who we met ${say(2800)}`))
  })

  test('a second paste goes on under the first at the same size', () => {
    const b1 = addWriting([{ day: 1, line: '', text: say(7000) }])(book()), b = addWriting([{ day: 1, line: 'More', text: 'A few words.' }])(b1)
    expect(new Set(writingPagesOf(b, 1).flatMap(answersOn).map((e) => e.sizePt))).toEqual(new Set([12]))
    expect(writingPagesOf(b, 1).length).toBe(writingPagesOf(b1, 1).length)
    sound(b)
  })
})

describe('other letters', () => {
  /** The page's texts, measured from its safe area: a page that comes to lie on the other side keeps clear of the fold, as any. */
  const asLaid = (b: Book, id: string) => { const p = b.pages.find((x) => x.id === id)!, s = area(b, p); return written(p).map((e) => ({ ...e, box: { ...e.box, x: +(e.box.x - s.x).toFixed(6) } })) }
  /** The book with every answer on the page in bold, which takes more room, and laid out for it. */
  const inBold = (b: Book, pageId: string) => {
    const bold = { ...b, pages: b.pages.map((p) => (p.id === pageId ? { ...p, elements: p.elements.map((e) => (isWriting(e) ? { ...e, bold: true as const } : e)) } : p)) }
    return relayWriting(b)(bold)
  }
  const byHand = (b: Book, pageId: string, change: Partial<TextEl> | ((e: TextEl) => Partial<TextEl>)) => ({ ...b,
    pages: b.pages.map((p) => (p.id === pageId ? { ...p, elements: p.elements.map((e) => (isWriting(e) ? { ...e, ...(typeof change === 'function' ? change(e) : change) } : e)) } : p)) })

  test.each<[string, (e: TextEl) => Partial<TextEl>]>([
    ['moved', (e) => ({ box: { ...e.box, x: e.box.x + 5, y: e.box.y + 9 } })],
    ['turned', () => ({ rotation: 4 })],
    ['made narrower', (e) => ({ box: { ...e.box, w: e.box.w - 20 } })],
  ])('a page %s by hand stays as it is within a part that runs on: the words go on a page before it', (_, change) => {
    const t = say(9000), b0 = addWriting([{ day: 1, line: 'Day one', text: t }])(book())
    const [first, second] = writingPagesOf(b0, 1), b = byHand(b0, second.id, change)
    const c = inBold(b, first.id), pages = writingPagesOf(c, 1)
    expect(asLaid(c, second.id)).toEqual(asLaid(b, second.id))
    expect(pages.findIndex((p) => p.id === second.id)).toBe(2)
    expect(pages).toHaveLength(writingPagesOf(b, 1).length + 1)
    expect(allWords(c, 1)).toEqual(wordsIn(`Day one ${t}`))
    expect(new Set(pages.flatMap(answersOn).map((e) => e.block)).size).toBe(1)
    expect(c.pages.length % 4).toBe(0)
  })

  test('nor is one of whole blocks behind a page that gets too full', () => {
    let b = addWriting([{ day: 1, line: 'Pasted', text: say(5000) }])(book())
    b = addWriting([{ day: 1, line: 'Other', text: say(3000) }])(b)
    const pages = writingPagesOf(b, 1), last = pages.at(-1)!
    b = byHand(b, last.id, (e) => ({ box: { ...e.box, y: e.box.y + 15 } }))
    const c = pages.slice(0, -1).reduce((x, p) => inBold(x, p.id), b)
    expect(asLaid(c, last.id)).toEqual(asLaid(b, last.id))
    expect(allWords(c, 1)).toEqual(allWords(b, 1))
  })

  test('words added to the page before still go on to it, as they did', () => {
    const b0 = addWriting([{ day: 1, line: 'Day one', text: say(9000) }])(book())
    const [first, second] = writingPagesOf(b0, 1), b = byHand(b0, second.id, (e) => ({ box: { ...e.box, y: e.box.y + 9 } }))
    const a = answersOn(first)[0], c = finishAnswer(first.id, a.id, `${a.text.trimEnd()} ${say(200)}`)(b)
    expect(writingPagesOf(c, 1).length).toBe(writingPagesOf(b, 1).length)
    expect(answersOn(c.pages.find((p) => p.id === second.id)!)[0].box.y).toBeCloseTo(area(c, second).y)
  })
})

describe('a row of emoji parted by the foot of a page', () => {
  /** Breaks lines within such a row, as print and the canvas do; the guess never does. */
  const plain = (s: string) => /^[\0-\u024f]*$/.test(s)
  const walk = (t: string, pt: number, w: number, max: number) => {
    const columns = Math.floor(w / (pt * PT_TO_MM * 0.5))
    let lines = 1, used = 0, end = 0, at = 0, gap = 0
    for (const token of t.match(/\n| +|[^\n ]+/g) ?? []) for (const part of plain(token) ? [token] : breakParts(token)) {
      const next = at + part.length, wide = plain(part) ? part.length : graphemes(part).reduce((n, g) => n + (isEmoji(g) ? 2 : 1), 0)
      if (part === '\n') { if (++lines > max) return { lines, end: at }; used = gap = 0; end = next }
      else if (part[0] === ' ') gap = used ? wide : 0
      else {
        if (used && used + gap + wide > columns) { if (++lines > max) return { lines, end }; used = 0; gap = 0 }
        used += gap + wide; gap = 0; end = next
      }
      at = next
    }
    return { lines, end: t.length }
  }
  const m: Measure = { lines: (t, _, pt, w) => walk(t, pt, w, Infinity).lines, cut: (t, _, pt, w, lines) => walk(t, pt, w, lines).end }
  const pasted = (text: string) => addWriting([{ day: 1, line: '', text }], m)(book())
  const firstTwo = (b: Book) => writingPagesOf(b, 1).slice(0, 2).map((p) => answersOn(p)[0].text)
  const more = (b: Book) => { const page = writingPagesOf(b, 1)[0], a = answersOn(page)[0]; return finishAnswer(page.id, a.id, `We were tired today. ${say(300)} ${a.text}`, m)(b) }
  /** How much is written before the foot of the first page, about. */
  const page = firstTwo(pasted(say(9000)))[0].length
  test.each([['one of a sign', '😀'], ['families', '👨‍👩‍👧'], ['flags', '🇳🇵'], ['hearts', '❤️'], ['hands in a colour', '👍🏽']])('%s comes back whole', (_, sign) => {
    let parted = 0
    for (let n = page - 60; n < page; n++) {
      const row = sign.repeat(9), b = pasted(`${say(n)} ${row} ${say(3000)}`), [a, z] = firstTwo(b)
      if (!a.endsWith(sign) || !z.startsWith(sign)) continue
      parted++
      expect(writtenAnswers(more(b), 1).join('')).toContain(row)
    }
    expect(parted).toBeGreaterThan(0)
  })
  test('a row longer than a line stays apart from the paragraph after it', () => {
    let at = 0
    for (let n = page - 400; n < page; n += 2) {
      const row = '😀'.repeat(60), b = pasted(`${say(n)}\n\n${row}\n\nNext day. ${say(3000)}`), [a, z] = firstTwo(b)
      if (!a.endsWith('😀') || !z.startsWith('Next')) continue
      at++
      expect(writtenAnswers(more(b), 1).join('')).toContain('😀\n\nNext')
    }
    expect(at).toBeGreaterThan(0)
  })
  test('paragraphs that end or begin with one stay apart', () => {
    for (const [end, start] of [['🎉', 'Next'], ['Bye.', '🌧 Rain'], ['🎉', '🌧 Rain']]) {
      let at = 0
      for (let n = page - 260; n < page; n += 2) {
        const b = pasted(`${say(n)}\n\nA good day ${end}\n\n${start} all day. ${say(3000)}`)
        // Only where the blank line had no room at the foot of the page.
        if (!firstTwo(b)[0].endsWith(end)) continue
        at++
        expect(writtenAnswers(more(b), 1).join('')).toContain(`${end}\n\n${start}`)
      }
      expect(at, `${end} ${start}`).toBeGreaterThan(0)
    }
  })
})

describe('the rest of the book', () => {
  test("friends' notes stay after the writing and keep their words", () => {
    const b0 = book({ crew: [{ id: 'm', name: 'Priya' }] })
    const noted = addFriendNotes({ memberId: 'm', memberName: 'Priya', title: 'Nepal', days: [], notes: {}, other: 'Lovely trip.' }, [])(b0)
    const friends = { ...pg('f1', 'content', 1), elements: [{ ...written(addWriting([{ day: 1, line: '', text: 'x' }])(b0).pages[4])[0], id: 'fn', role: 'friend-note' as const, text: 'Hi' }] }
    const b1 = { ...noted, pages: [...noted.pages.slice(0, 4), friends, ...noted.pages.slice(4)] }
    b1.pages.splice(b1.pages.findIndex((p) => p.kind === 'notes' && !p.elements.length), 1)
    const b = addWriting([{ day: 1, line: '', text: say(8000) }])(b1)
    const at = b.pages.findIndex((p) => p.id === 'f1')
    expect(b.pages[at].elements[0]).toMatchObject({ text: 'Hi' })
    expect(b.pages.indexOf(writingPagesOf(b, 1).at(-1)!)).toBe(at - 1)
    expect(b.pages.flatMap((p) => p.elements).filter((e) => e.type === 'text' && e.role === 'friend-note')).toHaveLength(2)
  })

  test('a panorama stays on one spread, whatever is written before it and edited later', () => {
    const pages = [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'), pg('d1', 'content', 1, [photo('e1')]),
      pg('l', 'content', 2, [photo('pl', { id: 'P', half: 'left' })]), pg('r', 'content', 2, [photo('pr', { id: 'P', half: 'right' })]),
      pg('d3', 'content', 3, [photo('e3')]), pg('back', 'back')]
    for (const n of [200, 5000, 8000, 12000]) {
      let b = addWriting([1, 2, 3].map((day) => ({ day, line: `Day ${day}`, text: say(n) })))(book({}, pages))
      const p = writingPagesOf(b, 1)[0], a = answersOn(p)[0]
      for (let i = 0; i < 2; i++) {
        const at = b.pages.findIndex((x) => x.id === 'l')
        expect(pageSide(at)).toBe('left')
        expect(startsPair(b.pages, at)).toBe(true)
        expect(b.pages.filter((x) => x.kind === 'content' && !x.elements.length).length).toBeLessThanOrEqual(1)
        sound(b)
        b = finishAnswer(p.id, a.id, `${a.text} ${say(2000)}`)(b)
      }
    }
  })
})

describe('no word is lost', () => {
  test('in 200 made-up cases of pasting, typing and editing', () => {
    let seed = 7
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
    const bits = ['tea', 'monk', 'Hängebrücke', 'झोलुङ्गे', '旅行の日', '😀', 'UNBELIEVABLE', 'x'.repeat(130), 'a', '—', '12:30', 'the', 'river,', 'and']
    let made = 0
    const prose = (n: number) => Array.from({ length: n }, () => `${bits[rnd(bits.length)]}${made++}${['', '', '', '', '', '\n', '\n\n'][rnd(7)]}`).join(' ').trim()
    const joined = (b: Book) => writingPagesOf(b, 1).map((p) => written(p).map((e) => e.text).join('')).join('').replace(/\s/g, '')
    for (let i = 0; i < 200; i++) {
      let b = book({ theme: THEMES[i % 4] }), want = ''
      if (rnd(2)) {
        b = addPrompt(1, 'Who?', ids('1'))(b)
        const t = prose(1 + rnd(200))
        b = finishAnswer(writingPagesOf(b, 1)[0].id, 'a1', t)(b)
        want += `Who?${t}`
      }
      const parts = Array.from({ length: 1 + rnd(4) }, (_, k) => ({ day: 1, line: rnd(2) ? `Title${k}` : '', text: prose(1 + rnd(rnd(4) ? 120 : 900)) }))
      b = addWriting(parts)(b)
      want = (want + parts.map((p) => p.line + p.text).join('')).replace(/\s/g, '')
      expect(joined(b)).toBe(want)
      sound(b)
      for (let k = 0; k < 2; k++) {
        const pages = writingPagesOf(b, 1), p = pages[rnd(pages.length)], as = answersOn(p), a = as[rnd(as.length)]
        const more = `zz${prose(1 + rnd(60))}`
        const words = wordsIn(allWords(b, 1).join(' ') + ' ' + more).join('')
        b = finishAnswer(p.id, a.id, `${a.text} ${more}`)(b)
        // Every letter is still there, and the new words stand together.
        expect([...joined(b)].sort().join('')).toBe([...words].sort().join(''))
        expect(joined(b)).toContain(more.replace(/\s/g, ''))
        sound(b)
      }
    }
  })
})

describe('in print', () => {
  const texts: Record<string, string> = {
    english: say(9000), short: 'Tea\nWalk\nBridge\n\n'.repeat(120).trim(),
    german: 'Heute sind wir frühmorgens aufgebrochen und über schwankende Hängebrücken gewandert. '.repeat(100).trim(),
    nepali: 'हामी बिहान सबेरै लुक्लाबाट हिँड्यौं र नदीको किनारमा पुग्यौं। '.repeat(100).trim(),
    capitals: say(7000).toUpperCase(), chinese: '我们早上离开了村子，慢慢走到河边。那里有一座很长的桥，在风中摇晃。'.repeat(120),
    emoji: 'Fun 😀😀 day 🎉 '.repeat(300).trim(),
  }
  for (const theme of THEMES) for (const [name, t] of Object.entries(texts)) {
    test(`${theme}, ${name}: the words stay in the safe area`, () => {
      const parts = [{ day: 1, line: 'A TITLE IN CAPITALS', text: t }, { day: 1, line: 'Next', text: say(400) }, { day: 2, line: '', text: say(300) }]
      const guessed = addWriting(parts)(book({ theme }))
      sound(guessed)
      printedInside(guessed)
    })
  }

  for (const theme of THEMES) test(`${theme}, with the real measure: a full page starts at its top and each box is as tall as its words`, () => {
    for (const t of [say(3300), texts.chinese.slice(0, 1200)]) {
      const parts = [{ day: 1, line: 'Walk', text: t }, { day: 1, line: '', text: 'Bed.' }]
      const b = addWriting(parts, exact)(book({ theme, trim: { w: 148, h: 148, preset: 'custom' } }))
      expect(writingPagesOf(b, 1).length).toBeGreaterThan(1)
      sound(b)
      printedInside(b)
      for (const e of writingPagesOf(b, 1).flatMap(written)) expect(e.box.h).toBeCloseTo(real(e), 3)
      expect(allWords(b, 1).join('')).toBe(wordsIn(`Walk ${t} Bed.`).join(''))
      const [p] = writingPagesOf(b, 1), a = answersOn(p)[0]
      const c = finishAnswer(p.id, a.id, `${a.text} And tea.`, exact)(b)
      sound(c)
      printedInside(c)
    }
  })

  test('a new answer is three lines as they are drawn', () => {
    const b = addPrompt(1, 'Who we met', ids('1'), exact)(book()), a = answersOn(writingPagesOf(b, 1)[0])[0]
    expect(a.box.h).toBeCloseTo(3 * 14 * PT_TO_MM * LINE_HEIGHT)
  })
})

describe('speed', () => {
  const n = 200_000
  const cases: Record<string, { day: number; line: string; text: string }[]> = {
    'one part': [{ day: 1, line: 'Long', text: say(n) }],
    '400 parts on one day': Array.from({ length: 400 }, (_, i) => ({ day: 1, line: `T${i}`, text: say(n / 400) })),
    'without any space': [{ day: 1, line: '', text: 'x'.repeat(n) }],
    'Chinese without any space': [{ day: 1, line: '', text: '旅'.repeat(n) }],
  }
  for (const [name, parts] of Object.entries(cases)) {
    test(`${name}: 200,000 characters within a second, and an edit after`, () => {
      const t0 = performance.now(), b = addWriting(parts)(book())
      expect(performance.now() - t0).toBeLessThan(1000)
      const p = writingPagesOf(b, 1)[0], a = answersOn(p)[0], t1 = performance.now()
      finishAnswer(p.id, a.id, `${a.text} And tea.`)(b)
      expect(performance.now() - t1).toBeLessThan(1000)
      expect(allWords(b, 1).join('').length).toBe(parts.reduce((k, x) => k + (x.line + x.text).replace(/\s/g, '').length, 0))
    })
  }
  test('a long diary in letters of more than one part', () => {
    const t0 = performance.now()
    addWriting([{ day: 1, line: '', text: 'हामी बिहान सबेरै लुक्लाबाट हिँड्यौं र नदीको किनारमा पुग्यौं। '.repeat(3300) }])(book())
    expect(performance.now() - t0).toBeLessThan(1000)
  })
  test('on the smallest pages an edit at the front of a long part goes through them all', () => {
    const b = addWriting([{ day: 1, line: '', text: say(100_000) }])(book({ trim: { w: 60, h: 60, preset: 'custom' } }))
    const p = writingPagesOf(b, 1)[0], a = answersOn(p)[0], t0 = performance.now()
    const c = finishAnswer(p.id, a.id, `${a.text} ${say(60)}`)(b)
    expect(performance.now() - t0).toBeLessThan(2000)
    expect(writtenAnswers(c, 1).join(' ').split(/\s+/).length).toBe(wordsIn(say(100_000)).length + wordsIn(say(60)).length)
  })
  test('a typed answer of 200,000 characters without any space', () => {
    const b = addPrompt(1, 'Who?', ids('1'))(book()), t0 = performance.now()
    const c = finishAnswer(writingPagesOf(b, 1)[0].id, 'a1', 'x'.repeat(n))(b)
    expect(performance.now() - t0).toBeLessThan(1000)
    expect(writtenAnswers(c, 1).join('').length).toBe(n)
  })
})
