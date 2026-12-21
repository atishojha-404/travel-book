// Writing prompts: adding a block to a day's writing page, finishing an answer, restacking and overflow.
import { describe, expect, test } from 'vitest'
import { estimateTextHeightMm } from '../../src/core/layout/diary'
import { pageSide } from '../../src/core/layout/spreads'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { paperBase } from '../../src/core/paper'
import { insertPageAfter } from '../../src/core/ops'
import { addPrompt, findElement, finishAnswer, isWritingPage, writingPagesOf } from '../../src/core/prompts'
import { STYLES, fadeInk, stylePaper } from '../../src/core/styles'
import { safeBox } from '../../src/core/units'

type TextEl = Extract<Element, { type: 'text' }>
const photo = (id: string, panorama?: { id: string; half: 'left' | 'right' }): Element =>
  ({ id, type: 'photo', photoId: 'p1', box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', ...(panorama ? { panorama } : {}) }) as Element
const txt = (id: string, text: string, role: TextEl['role'], extra: Partial<TextEl> = {}): TextEl =>
  ({ id, type: 'text', box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, text, font: 'kalam', sizePt: 14, color: '#000000', align: 'left', role, ...extra })
const pg = (id: string, kind: Page['kind'], day?: number, elements: Element[] = []): Page =>
  ({ id, kind, background: kind === 'notes' ? 'lined' : 'plain', elements, ...(day !== undefined ? { day } : {}) })
const sticker = (id: string): Element => ({ id, type: 'sticker', box: { x: 30, y: 40, w: 12, h: 12 }, rotation: 0, stickerId: 'tw:1f3d4' })

/** cover, crew, dedication, days 1-3 (day 1 followed by its friends' notes page), blank notes pages, back: 12 pages. */
function book(over: Partial<Book> = {}, pages?: Page[]): Book {
  return {
    ...newBook('Nepal', 'Atish'),
    pages: pages ?? [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'),
      pg('d1', 'content', 1, [photo('e1')]), pg('f1', 'content', 1, [txt('fh', 'Notes from friends · Day 1', 'friends-heading'), txt('fn', 'Hi', 'friend-note')]),
      pg('d2', 'content', 2, [photo('e2')]), pg('d3', 'content', 3, [photo('e3')]),
      pg('n1', 'notes'), pg('n2', 'notes'), pg('n3', 'notes'), pg('n4', 'notes'), pg('back', 'back')],
    ...over,
  }
}
const ids = (n: string) => ({ block: `b${n}`, prompt: `p${n}`, answer: `a${n}` })
const texts = (p: Page) => p.elements.flatMap((e) => (e.type === 'text' ? [e] : []))
const el = (b: Book, id: string) => b.pages.flatMap(texts).find((e) => e.id === id)!
const pageOf = (b: Book, id: string) => b.pages.find((p) => p.elements.some((e) => e.id === id))!
const area = (b: Book, p: Page) => safeBox(b, pageSide(b.pages.indexOf(p)))
const W = (b: Book) => safeBox(b, 'right').w
const line = (b: Book, pt: number, gem = 0.5) => estimateTextHeightMm('x', pt, W(b), gem)
/** Page ids without the blank notes pages (the padding, which re-padding trims to what the count needs). */
const real = (b: Book) => b.pages.filter((p) => p.kind !== 'notes' || p.elements.length).map((p) => p.id)
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ')

/** A writing page for `day` holding the given blocks ([block id, prompt or null, answer or null]), stacked loosely. */
function writingPage(b: Book, id: string, day: number, blocks: [string, string | null, string | null][]): Page {
  const s = safeBox(b, 'right')
  let y = s.y
  const elements: Element[] = []
  for (const [blk, prompt, answer] of blocks) {
    if (prompt !== null) { elements.push(txt(`p${blk}`, prompt, 'prompt', { block: blk, box: { x: s.x, y, w: s.w, h: 5 }, sizePt: 11 })); y += 6 }
    if (answer !== null) { elements.push(txt(`a${blk}`, answer, 'prompt-answer', { block: blk, box: { x: s.x, y, w: s.w, h: 5 } })); y += 9 }
  }
  return { id, kind: 'content', day, ...stylePaper(b.theme, 'notes'), elements }
}

/** Height of stacked blocks ([prompt, answer]) at `pt`, by the rules: 1 mm inside a block, 4 mm between. */
function stackH(b: Book, blocks: [string | null, string][], pt: number, gem = 0.5): number {
  const w = W(b)
  return blocks.reduce((sum, [p, a], i) => sum + (i ? 4 : 0) + (p !== null ? estimateTextHeightMm(p, pt - 3, w, gem) + 1 : 0)
    + Math.max(estimateTextHeightMm(a, pt, w, gem), line(b, pt, gem)), 0)
}

describe('addPrompt', () => {
  test('first prompt makes a notes-paper writing page right after the day, before friends notes', () => {
    const b0 = book()
    const b = addPrompt(1, 'Best thing we ate', ids('1'))(b0)
    const wp = writingPagesOf(b, 1)
    expect(wp).toHaveLength(1)
    const order = b.pages.map((p) => p.id)
    expect(order.indexOf(wp[0].id)).toBe(order.indexOf('d1') + 1)
    expect(order.indexOf('f1')).toBe(order.indexOf(wp[0].id) + 1)
    expect(wp[0]).toMatchObject({ kind: 'content', day: 1, ...stylePaper(b.theme, 'notes') })
    expect(isWritingPage(b.pages.find((p) => p.id === 'f1')!)).toBe(false)
    expect(findElement(b, 'a1')).toEqual({ pageId: wp[0].id })
    expect(findElement(b, 'nope')).toBeNull()
  })

  test('second prompt on the day reuses the page and goes under the first block', () => {
    let b = addPrompt(1, 'Best thing we ate', ids('1'))(book())
    b = addPrompt(1, 'What went wrong', ids('2'))(b)
    expect(writingPagesOf(b, 1)).toHaveLength(1)
    const a1 = el(b, 'a1'), p2 = el(b, 'p2')
    expect(pageOf(b, 'p2')).toBe(pageOf(b, 'a1'))
    expect(p2.box.y).toBeCloseTo(a1.box.y + a1.box.h + 4)
  })

  test('the new block: prompt 11 pt faint ink, empty answer 3 lines at 14 pt, shared block id', () => {
    const b = addPrompt(1, 'Best thing we ate', ids('1'))(book())
    const page = writingPagesOf(b, 1)[0]
    const s = area(b, page)
    const p = el(b, 'p1'), a = el(b, 'a1')
    expect(p).toMatchObject({ role: 'prompt', text: 'Best thing we ate', sizePt: 11, align: 'left', block: 'b1', font: STYLES.diary.bodyFont })
    expect(p.color).toBe(fadeInk(STYLES.diary.ink, paperBase(page.background, page.paperColor), 0.45))
    expect(p.box).toEqual({ x: s.x, y: s.y, w: s.w, h: estimateTextHeightMm('Best thing we ate', 11, s.w) })
    expect(a).toMatchObject({ role: 'prompt-answer', text: '', sizePt: 14, align: 'left', block: 'b1', color: STYLES.diary.ink, font: STYLES.diary.bodyFont })
    expect(a.box.x).toBe(s.x)
    expect(a.box.w).toBe(s.w)
    expect(a.box.y).toBeCloseTo(p.box.y + p.box.h + 1)
    expect(a.box.h).toBeCloseTo(3 * line(b, 14))
  })

  test('a day ending on a panorama left half gets its writing page after the pair', () => {
    const pages = [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'),
      pg('d1', 'content', 1, [photo('l', { id: 'x', half: 'left' })]), pg('d1b', 'content', undefined, [photo('r', { id: 'x', half: 'right' })]),
      pg('d2', 'content', 2, [photo('e2')]), pg('n1', 'notes'), pg('back', 'back')]
    const b = addPrompt(1, 'Best thing we ate', ids('1'))(book({}, pages))
    const order = b.pages.map((p) => p.id)
    expect(order.indexOf('d1b')).toBe(order.indexOf('d1') + 1)
    expect(order.indexOf(writingPagesOf(b, 1)[0].id)).toBe(order.indexOf('d1b') + 1)
  })

  test('the book stays a multiple of 4 and the back cover stays last', () => {
    let b = book()
    for (const [day, n] of [[1, '1'], [2, '2'], [3, '3'], [2, '4']] as const) {
      b = addPrompt(day, 'Who we met', ids(n))(b)
      expect(b.pages.length % 4).toBe(0)
      expect(b.pages[b.pages.length - 1].kind).toBe('back')
      expect(b.pages[0].id).toBe('cover')
    }
    expect(writingPagesOf(b, 2)).toHaveLength(1)
  })

  test('a block that does not fit under the last block goes on a new writing page straight after', () => {
    const b0 = book()
    const s = safeBox(b0, 'right')
    const full = writingPage(b0, 'w1', 1, [['x', 'Old', 'old']])
    full.elements = full.elements.map((e) => (e.id === 'ax' ? { ...e, box: { ...e.box, h: s.h - 12 } } : e))
    const pages = b0.pages.slice()
    pages.splice(4, 0, full)
    pages.splice(pages.findIndex((p) => p.id === 'n4'), 1)
    const b = addPrompt(1, 'Who we met', ids('1'))({ ...b0, pages })
    const wp = writingPagesOf(b, 1)
    expect(wp.map((p) => p.id)[0]).toBe('w1')
    expect(wp).toHaveLength(2)
    expect(b.pages.indexOf(wp[1])).toBe(b.pages.indexOf(wp[0]) + 1)
    expect(pageOf(b, 'p1')).toBe(wp[1])
    expect(el(b, 'p1').box.y).toBe(area(b, wp[1]).y)
  })

  test('a day with no pages leaves the book unchanged', () => {
    const b = book()
    expect(addPrompt(9, 'Who we met', ids('1'))(b)).toBe(b)
  })
})

describe('finishAnswer', () => {
  test('finishing with blank text removes the block and the now-empty page', () => {
    const b0 = book()
    const b1 = addPrompt(1, 'Best thing we ate', ids('1'))(b0)
    const wp = writingPagesOf(b1, 1)[0]
    const b = finishAnswer(wp.id, 'a1', '  \n ')(b1)
    expect(real(b)).toEqual(real(b0))
    expect(b.pages.length % 4).toBe(0)
    expect(writingPagesOf(b, 1)).toHaveLength(0)
  })

  test('blank text on one of two blocks removes only that block', () => {
    let b = addPrompt(1, 'Best thing we ate', ids('1'))(book())
    b = addPrompt(1, 'Who we met', ids('2'))(b)
    const wp = writingPagesOf(b, 1)[0]
    b = finishAnswer(wp.id, 'a2', '')(b)
    expect(texts(writingPagesOf(b, 1)[0]).map((t) => t.id)).toEqual(['p1', 'a1'])
  })

  test('Escape on an empty answer removes the block; on a written answer changes nothing', () => {
    const b0 = book()
    const b1 = addPrompt(1, 'Best thing we ate', ids('1'))(b0)
    const wp = writingPagesOf(b1, 1)[0]
    const gone = finishAnswer(wp.id, 'a1', null)(b1)
    expect(writingPagesOf(gone, 1)).toHaveLength(0)
    expect(real(gone)).toEqual(real(b0))
    const written = finishAnswer(wp.id, 'a1', 'Momos')(b1)
    expect(el(written, 'a1').text).toBe('Momos')
    expect(finishAnswer(wp.id, 'a1', null)(written)).toBe(written)
  })

  test('a page that still has a sticker stays when its last block goes', () => {
    const b1 = addPrompt(1, 'Best thing we ate', ids('1'))(book())
    const wp = writingPagesOf(b1, 1)[0]
    const withSticker = { ...b1, pages: b1.pages.map((p) => (p.id === wp.id ? { ...p, elements: [...p.elements, sticker('st')] } : p)) }
    const b = finishAnswer(wp.id, 'a1', ' ')(withSticker)
    const kept = b.pages.find((p) => p.id === wp.id)!
    expect(kept.elements.map((e) => e.id)).toEqual(['st'])
    expect(b.pages.length).toBe(withSticker.pages.length)
  })

  test('an unknown page or answer leaves the book unchanged', () => {
    const b = addPrompt(1, 'Best thing we ate', ids('1'))(book())
    expect(finishAnswer('nope', 'a1', 'x')(b)).toBe(b)
    expect(finishAnswer(writingPagesOf(b, 1)[0].id, 'nope', 'x')(b)).toBe(b)
  })
})

describe('restack', () => {
  test('restack sizes answers to their text and shrinks to 10 pt before moving blocks', () => {
    let b = addPrompt(1, 'Best thing we ate', ids('1'))(book())
    b = addPrompt(1, 'Who we met', ids('2'))(b)
    const wp = writingPagesOf(b, 1)[0]
    const s = area(b, wp)
    b = finishAnswer(wp.id, 'a1', 'Momos')(b)
    const a1 = el(b, 'a1'), p2 = el(b, 'p2'), a2 = el(b, 'a2')
    expect(a1.sizePt).toBe(14)
    expect(a1.box.h).toBeCloseTo(line(b, 14))
    expect(p2.box.y).toBeCloseTo(a1.box.y + a1.box.h + 4)
    expect(a2.box.h).toBeCloseTo(line(b, 14)) // an empty answer is at least one line once restacked
    expect(el(b, 'p1').box.y).toBe(s.y)

    // A text that is too tall at 14 pt but fits at a smaller size: everything shrinks together, nothing moves.
    let n = 10
    while (stackH(b, [['Best thing we ate', words(n)], ['Who we met', '']], 14) <= s.h) n += 10
    const long = words(n)
    expect(stackH(b, [['Best thing we ate', long], ['Who we met', '']], 10)).toBeLessThanOrEqual(s.h)
    let want = 14
    while (stackH(b, [['Best thing we ate', long], ['Who we met', '']], want) > s.h) want--
    b = finishAnswer(wp.id, 'a1', long)(b)
    expect(writingPagesOf(b, 1)).toHaveLength(1)
    expect(el(b, 'a1').sizePt).toBe(want)
    expect(el(b, 'a2').sizePt).toBe(want)
    expect(el(b, 'p1').sizePt).toBe(want - 3)
    expect(el(b, 'a2').box.y + el(b, 'a2').box.h).toBeLessThanOrEqual(s.y + s.h + 1e-6)
  })

  test('overflow at 10 pt moves whole bottom blocks to the front of the next writing page', () => {
    const b0 = book()
    const s = safeBox(b0, 'right')
    let n = 10
    while (stackH(b0, [['A', words(n)], ['B', 'b']], 10) <= s.h) n += 5
    n -= 5 // A and B fit at 10 pt; C does not fit with them
    expect(stackH(b0, [['A', words(n)], ['B', 'b'], ['C', 'c']], 10)).toBeGreaterThan(s.h)
    const w1 = writingPage(b0, 'w1', 1, [['A', 'A', ''], ['B', 'B', 'b'], ['C', 'C', 'c']])
    const w2 = writingPage(b0, 'w2', 1, [['D', 'D', 'd']])
    const pages = b0.pages.slice()
    pages.splice(4, 0, w1, w2)
    pages.splice(pages.findIndex((p) => p.id === 'n3'), 2)
    const start = { ...b0, pages }
    const b = finishAnswer('w1', 'aA', words(n))(start)
    const [p1, p2] = writingPagesOf(b, 1)
    expect(writingPagesOf(b, 1)).toHaveLength(2)
    expect(texts(p1).map((t) => [t.id, t.sizePt])).toEqual([['pA', 7], ['aA', 10], ['pB', 7], ['aB', 10]])
    const order = texts(p2).slice().sort((x, y) => x.box.y - y.box.y).map((t) => t.id)
    expect(order).toEqual(['pC', 'aC', 'pD', 'aD'])
    expect(el(b, 'pC').box.y).toBe(area(b, p2).y)
    expect(el(b, 'aC').sizePt).toBe(14)

    // with no next writing page, one is made straight after
    const only = { ...start, pages: start.pages.filter((p) => p.id !== 'w2').concat([]) }
    only.pages.splice(only.pages.length - 1, 0, pg('n9', 'notes'))
    const b2 = finishAnswer('w1', 'aA', words(n))(only)
    const wp = writingPagesOf(b2, 1)
    expect(wp).toHaveLength(2)
    expect(b2.pages.indexOf(wp[1])).toBe(b2.pages.indexOf(wp[0]) + 1)
    expect(texts(wp[1]).map((t) => t.id)).toEqual(['pC', 'aC'])
    expect(wp[1]).toMatchObject({ kind: 'content', day: 1, ...stylePaper(b2.theme, 'notes') })
    expect(b2.pages.length % 4).toBe(0)
    expect(b2.pages[b2.pages.length - 1].kind).toBe('back')
  })

  test('an answer longer than a page splits into a prompt-less continuation block; joined text is unchanged', () => {
    const b1 = addPrompt(1, 'Best thing we ate', ids('1'))(book())
    const wp = writingPagesOf(b1, 1)[0]
    const long = words(2500)
    const b = finishAnswer(wp.id, 'a1', long)(b1)
    const pages = writingPagesOf(b, 1)
    expect(pages.length).toBeGreaterThan(1)
    const all = pages.flatMap(texts)
    expect(all.filter((t) => t.role === 'prompt').map((t) => t.id)).toEqual(['p1'])
    const answers = all.filter((t) => t.role === 'prompt-answer')
    expect(answers[0].id).toBe('a1')
    expect(answers.map((t) => t.text).join('')).toBe(long)
    expect(new Set(answers.map((t) => t.block)).size).toBe(answers.length)
    for (const p of pages) {
      const s = area(b, p)
      for (const t of texts(p)) {
        expect(t.box.y).toBeGreaterThanOrEqual(s.y - 1e-6)
        expect(t.box.y + t.box.h).toBeLessThanOrEqual(s.y + s.h + 1e-6)
        expect(t.box.x).toBe(s.x)
      }
      for (const t of texts(p).filter((x) => x.role === 'prompt-answer')) expect(t.sizePt).toBeGreaterThanOrEqual(10)
    }
    for (let i = 1; i < pages.length; i++) expect(b.pages.indexOf(pages[i])).toBe(b.pages.indexOf(pages[i - 1]) + 1)
    expect(b.pages.length % 4).toBe(0)
  })

  test('a Vintage book measures with 0.6 em glyphs', () => {
    const b1 = addPrompt(1, 'Best thing we ate', ids('1'))(book({ theme: 'vintage' }))
    const wp = writingPagesOf(b1, 1)[0]
    const t = 'We walked up to the old temple and had tea with the monks while the clouds rolled in over the valley. '.repeat(2).trim()
    const b = finishAnswer(wp.id, 'a1', t)(b1)
    expect(el(b, 'a1').box.h).toBeCloseTo(estimateTextHeightMm(t, 14, W(b), 0.6))
    expect(el(b, 'a1').box.h).toBeGreaterThan(estimateTextHeightMm(t, 14, W(b), 0.5))
    expect(el(b, 'p1').box.h).toBeCloseTo(estimateTextHeightMm('Best thing we ate', 11, W(b), 0.6))
  })

  test('stickers on the page are not moved by a restack', () => {
    const b1 = addPrompt(1, 'Best thing we ate', ids('1'))(book())
    const wp = writingPagesOf(b1, 1)[0]
    const st = sticker('st')
    const withSticker = { ...b1, pages: b1.pages.map((p) => (p.id === wp.id ? { ...p, elements: [st, ...p.elements] } : p)) }
    const b = finishAnswer(wp.id, 'a1', 'Momos')(withSticker)
    const page = b.pages.find((p) => p.id === wp.id)!
    expect(page.elements[0]).toEqual(st)
    expect(el(b, 'a1').text).toBe('Momos')
  })
})

describe('pages inserted before a panorama pair', () => {
  /** cover, crew, dedication, day 1, day 2 opening on a panorama pair, day 3, back: 8 pages, the pair on a left page. */
  const panoBook = (): Book => book({}, [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'),
    pg('d1', 'content', 1, [photo('e1')]), pg('d2l', 'content', 2, [photo('pl', { id: 'P', half: 'left' })]),
    pg('d2r', 'content', 2, [photo('pr', { id: 'P', half: 'right' })]), pg('d3', 'content', 3, [photo('e3')]), pg('back', 'back')])
  /** Every page that is empty and not padding at the end: content pages with nothing on them. */
  const empties = (b: Book) => b.pages.filter((p) => p.kind === 'content' && !p.elements.length)
  const pairOk = (b: Book) => {
    const i = b.pages.findIndex((p) => p.id === 'd2l')
    expect(pageSide(i)).toBe('left')
    expect(b.pages[i + 1].id).toBe('d2r')
  }

  test('repeated Add page before the pair leaves at most one empty filler', () => {
    let b = panoBook()
    for (let i = 0; i < 6; i++) {
      b = insertPageAfter(3 + i)(b)
      b = { ...b, pages: b.pages.map((p, j) => (j === 4 + i ? { ...p, elements: [photo(`x${i}`)] } : p)) }
      expect(b.pages.length % 4).toBe(0)
      expect(empties(b).length).toBeLessThanOrEqual(1)
      pairOk(b)
    }
    // 3 front pages, d1, six filled pages, the pair, d3 and the back: 13, so 16 with at most 3 pages of padding.
    expect(b.pages.length).toBe(16)
  })

  test('writing on the day before the pair, and growing it, leaves at most one empty filler', () => {
    let b = addPrompt(1, 'Best thing we ate', ids('1'))(panoBook())
    expect(empties(b).length).toBeLessThanOrEqual(1)
    pairOk(b)
    b = finishAnswer(pageOf(b, 'a1').id, 'a1', words(50))(b)
    b = addPrompt(1, 'Who we met', ids('2'))(b)
    b = finishAnswer(pageOf(b, 'a2').id, 'a2', words(3000))(b)
    expect(empties(b).length).toBeLessThanOrEqual(1)
    pairOk(b)
    b = finishAnswer(pageOf(b, 'a1').id, 'a1', words(2500))(b)
    expect(empties(b).length).toBeLessThanOrEqual(1)
    pairOk(b)
    expect(b.pages.length % 4).toBe(0)
    expect(b.pages.at(-1)!.kind).toBe('back')
    // Nothing empty between day 1's last writing page and the pair.
    const lastW = b.pages.indexOf(writingPagesOf(b, 1).at(-1)!)
    expect(b.pages.findIndex((p) => p.id === 'd2l') - lastW).toBeLessThanOrEqual(2)
  })
})
