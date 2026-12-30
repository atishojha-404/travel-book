// Writing prompts: the questions offered for a day, which pages and prompts a book already has, and the ops that
// add a prompt block to a day's writing page, restack it when an answer is finished, and lay a pasted diary onto the pages.
import { mostCommonPlace } from './dayPlace'
import { highestAlt } from './dayLine'
import { inTheAir } from './flight'
import { groupByDay, type MediaItem } from './media'
import { graphemes, isEastAsian, isEmoji } from './graphemes'
import { text } from './layout/diary'
import { pageSide } from './layout/spreads'
import type { Book, Element, Page } from './model'
import { markUsed } from './model'
import { deletePage, insertIndex, insertPagesAfter, type Op } from './ops'
import { paperBase } from './paper'
import { LINE_HEIGHT, PT_TO_MM } from './style'
import { STYLES, fadeInk, stylePaper } from './styles'
import { safeBox } from './units'
import { sunLabel } from './sun'
import { guess, type Measure } from './writingFit'

export const GENERAL_PROMPTS: readonly string[] = [
  'Best thing we ate', 'What went wrong', 'The moment we laughed most', "Something we didn't expect", 'Overheard today',
  'The view I want to remember', 'Who we met', 'What it smelled and sounded like', "Today's small win", 'Where we got lost',
  'Best moment of the day', 'Something we found or bought', 'How we got around', 'The weather today', 'If we came back, we would…',
]
/** How many prompts the Write menu lists before "More prompts…". */
export const MENU_PROMPTS = 6
/** Added to the rebuild and page-size confirmations when an answer holds text. */
export const WRITING_WARNING = ' Your writing on the days is removed too; Earlier versions keeps a copy of the book from before.'
/** From this height (m) a day is "a climb". */
const CLIMB_M = 2500

/** A content page of a day that holds a writing prompt or an answer to one. */
export const isWritingPage = (p: Page): boolean =>
  p.kind === 'content' && p.day !== undefined && p.elements.some((e) => e.type === 'text' && (e.role === 'prompt' || e.role === 'prompt-answer'))

/** The day's writing pages, in book order. */
export const writingPagesOf = (book: Book, day: number): Page[] => book.pages.filter((p) => p.day === day && isWritingPage(p))

/** The prompt texts already on the day's writing pages. */
export function usedPrompts(book: Book, day: number): Set<string> {
  const used = new Set<string>()
  for (const p of writingPagesOf(book, day)) for (const e of p.elements) if (e.type === 'text' && e.role === 'prompt') used.add(e.text)
  return used
}

/** True when any answer holds text (a book with only empty answers has nothing to lose). */
export const hasWriting = (book: Book): boolean =>
  book.pages.some((p) => p.elements.some((e) => e.type === 'text' && e.role === 'prompt-answer' && e.text.trim() !== ''))

/**
 * The prompts for a day: those that apply to it (first/last day, new place, light, altitude), then the 15 general ones
 * starting at ((day - 1) * 3) mod 15 so each day opens differently; prompts already on the day's pages are dropped.
 * `shown` is the first MENU_PROMPTS of `all`. `items` are all the trip's photos, picked or not.
 */
export function dayPrompts(book: Book, day: number, items: MediaItem[]): { shown: string[]; all: string[] } {
  const picked = new Set(book.picks)
  const days = groupByDay(items.filter((i) => picked.has(i.id)), book.cameraOffsetsMin).filter((g) => g.date !== 'undated' && g.items.length)
  const placeOf = new Map(book.photos.map((p) => [p.id, p.place]))
  const placeOfDay = (g: (typeof days)[number]) => mostCommonPlace(g.items.map((i) => placeOf.get(i.id)))
  const at = days.findIndex((g) => g.day === day)
  const place = at >= 0 ? placeOfDay(days[at]) : undefined
  // New place: differs from the last earlier day whose place is known (a day with no place doesn't reset it).
  const before = days.slice(0, Math.max(at, 0)).map(placeOfDay).filter((x) => !!x).pop()
  const arriving = !!place && before !== place
  const mine = days.find((g) => g.day === day)?.items ?? []

  const pageDays = book.pages.flatMap((p) => (p.day !== undefined ? [p.day] : []))
  const first = pageDays.length ? Math.min(...pageDays) : null
  const last = pageDays.length ? Math.max(...pageDays) : null
  const light = new Set(mine.flatMap((i) => (i.gps && Number.isFinite(i.utc) && i.gps.every(Number.isFinite) ? [sunLabel(i.utc!, i.gps[0], i.gps[1])] : [])))
  // Flights are judged by every photo, picked or not, and only when a height could make this day a climb.
  const isClimb = (alt: number | null) => alt !== null && alt >= CLIMB_M
  const climbed = isClimb(highestAlt(mine)) && isClimb(highestAlt(mine, inTheAir(items, book.cameraOffsetsMin)))

  const specific: string[] = []
  if (day === first) specific.push('Getting there')
  if (day === last && day !== first) specific.push('Heading home')
  if (arriving) specific.push(`Arriving in ${place}`)
  if (light.has('sunrise')) specific.push('Up before the sun')
  if (light.has('sunset')) specific.push('Watching the sunset')
  if (climbed) specific.push('The climb')

  const start = (((day - 1) * 3) % GENERAL_PROMPTS.length + GENERAL_PROMPTS.length) % GENERAL_PROMPTS.length
  const general = GENERAL_PROMPTS.map((_, i) => GENERAL_PROMPTS[(start + i) % GENERAL_PROMPTS.length])
  const used = usedPrompts(book, day)
  const all = [...specific, ...general].filter((p) => !used.has(p))
  return { shown: all.slice(0, MENU_PROMPTS), all }
}

// ---- Writing pages: adding a prompt block, finishing its answer, restacking ----

type TextEl = Extract<Element, { type: 'text' }>
/**
 * One prompt block on a page: its text elements in stacking order (the prompt line, then the answer). A pasted part that
 * runs on over pages has a block on each, all with the same key.
 */
interface Block { key: string; els: TextEl[] }

const START_PT = 14
const MIN_PT = 10
/** The smallest size a pasted part is made to fit a page at, and the size of all that takes more than one. */
const PASTED_PT = 12
/** A part that does not fit starts at the foot of a page only with room for so many lines. */
const RUN_ON_LINES = 4
const PROMPT_SMALLER = 3
const INNER_GAP_MM = 1
const GAP_MM = 4
const NEW_ANSWER_LINES = 3
/** Share of the paper colour mixed into the ink for the fainter prompt line. */
const PROMPT_FADE = 0.45

const isBlockText = (e: Element): e is TextEl => e.type === 'text' && (e.role === 'prompt' || e.role === 'prompt-answer')
const isFriendsPage = (p: Page) => p.elements.some((e) => e.type === 'text' && (e.role === 'friends-heading' || e.role === 'friend-note'))
const indexOfPage = (b: Book, id: string) => b.pages.findIndex((p) => p.id === id)
const sideOf = (b: Book, id: string) => pageSide(indexOfPage(b, id))
const blockTop = (k: Block) => Math.min(...k.els.map((e) => e.box.y))

/** The page's blocks, top to bottom; a text with no block id is a block of its own. */
function blocksOf(p: Page): Block[] {
  const byKey = new Map<string, TextEl[]>()
  for (const e of p.elements) {
    if (!isBlockText(e)) continue
    const key = e.block ?? `el:${e.id}`
    byKey.set(key, [...(byKey.get(key) ?? []), e])
  }
  const order = (e: TextEl) => (e.role === 'prompt' ? 0 : 1)
  return [...byKey].map(([key, els]) => ({ key, els: els.slice().sort((x, y) => order(x) - order(y) || x.box.y - y.box.y) }))
    .sort((x, y) => blockTop(x) - blockTop(y))
}

/** The size of the page's answers (they share one after a restack), else 14 pt. */
const answerPt = (p: Page): number => p.elements.find((e): e is TextEl => isBlockText(e) && e.role === 'prompt-answer')?.sizePt ?? START_PT

/** The room there is for writing, the same on every page, and what texts take of it. */
interface Fit { w: number; h: number; m: Measure }
const fitOf = (b: Book, measure: Measure = guess(b)): Fit => { const { w, h } = safeBox(b, 'right'); return { w, h, m: measure } }
const linesMm = (f: Fit, lines: number, pt: number) => lines * (pt * PT_TO_MM) * (f.m.lineHeight ?? LINE_HEIGHT)
/** How many lines at `pt` go in `room` mm. */
const linesIn = (f: Fit, pt: number, room: number) => Math.floor((room + 1e-6) / linesMm(f, 1, pt))

/** The height of a text (at least a line), or Infinity when it is more than `room`: a long one is then not read to its end. */
function textH(f: Fit, t: string, el: TextEl, pt: number, room = Infinity): number {
  if (room !== Infinity) {
    const most = linesIn(f, pt, room)
    if (most < 1 || f.m.cut(t, el, pt, f.w, most) < t.length) return Infinity
  }
  return linesMm(f, Math.max(1, f.m.lines(t, el, pt, f.w)), pt)
}

/** An element's size when its page's answers have `pt`; its own when `pt` is null. */
const sizeAt = (e: TextEl, pt: number | null) => (pt === null ? e.sizePt : e.role === 'prompt' ? pt - PROMPT_SMALLER : pt)

/** The height of a block, or Infinity when it is more than `room`. */
function blockH(f: Fit, k: Block, pt: number | null, room = Infinity): number {
  let sum = 0
  for (let i = 0; i < k.els.length && sum <= room; i++) {
    if (i) sum += INNER_GAP_MM
    sum += textH(f, k.els[i].text, k.els[i], sizeAt(k.els[i], pt), room - sum)
  }
  return sum
}

/** How many of the blocks, from the first, fit a page, and how tall they stand. */
function fitting(f: Fit, blocks: Block[], pt: number | null): { count: number; used: number } {
  let count = 0, used = 0
  for (; count < blocks.length; count++) {
    const gap = count ? GAP_MM : 0, h = blockH(f, blocks[count], pt, f.h - used - gap)
    if (used + gap + h > f.h + 1e-6) break
    used += gap + h
  }
  return { count, used }
}

/** The largest size from 14 pt to `min` at which all the blocks fit a page, or null. */
function sizeFor(f: Fit, blocks: Block[], min: number): number | null {
  for (let pt = START_PT; pt >= min; pt--) if (fitting(f, blocks, pt).count === blocks.length) return pt
  return null
}

/** The elements of the blocks, stacked from `at` down. */
function stacked(f: Fit, blocks: Block[], pt: number | null, at: { x: number; y: number }): TextEl[] {
  let y = at.y
  return blocks.flatMap((k, i) => {
    if (i) y += GAP_MM
    return k.els.map((e, j) => {
      if (j) y += INNER_GAP_MM
      const sizePt = sizeAt(e, pt), h = textH(f, e.text, e, sizePt)
      const out = { ...e, box: { ...e.box, x: at.x, y, w: f.w, h }, sizePt }
      y += h
      return out
    })
  })
}

/**
 * A text in two: what fills at most `lines` lines, and the rest, which starts with a word. Nothing new is saved about a piece,
 * so what stands at the end of the first tells `rejoin` what was between them: a space always stays there, with the word
 * before it going on to the rest where it has no room; line ends stay all or, where they would make it taller, not at all.
 */
function splitText(f: Fit, t: string, el: TextEl, pt: number, lines: number): [string, string] {
  const n = f.m.cut(t, el, pt, f.w, lines)
  if (n >= t.length) return [t, '']
  const whole = t.slice(0, Math.max(1, n)).trimEnd()
  if (!whole) { const words = t.trimStart(); return words ? splitText(f, words, el, pt, lines) : ['', ''] }
  const tall = (s: string) => f.m.lines(s, el, pt, f.w)
  const gapAfter = (head: string) => /^\s*/.exec(t.slice(head.length))![0]
  for (let head = whole; head;) {
    const gap = gapAfter(head), rest = t.slice(head.length + gap.length)
    if (!gap) return [head, rest] // within a word
    if (gap.includes('\n')) {
      // The last line was one word that filled it, and words above it are no place to part: see below.
      if (head !== whole) break
      return [tall(head + gap) <= lines ? head + gap : head, rest]
    }
    const high = tall(head)
    for (const g of gap.length > 1 ? [gap, ' '] : [gap]) if (tall(head + g) <= high) return [head + g, rest]
    let at = head.length
    while (at > 0 && !/\s/.test(head[at - 1])) at--
    head = head.slice(0, at).trimEnd()
  }
  return [whole, t.slice(whole.length + gapAfter(whole).length)]
}

const NO_SPACES = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
/**
 * Two pieces of a text put together again. Without a space or line end between them they were parted within a word longer than
 * a line or in a script without spaces, or line ends were dropped there: those come back, as the text has them elsewhere.
 * Between two emoji either may be so. A row of them was parted because its line was full, so where the next still goes on the
 * line it was a line end; where the line's start is not known they are taken for a row, as signs side by side mostly are.
 */
function rejoin(f: Fit, a: string, b: string, el: TextEl): string {
  if (!a || !b || /\s$/.test(a.slice(-1)) || /^\s/.test(b)) return a + b
  const last = graphemes(a.slice(-32)).at(-1)!, first = graphemes(b.slice(0, 32))[0]
  if ([last, first].some((c) => isEastAsian(c) || NO_SPACES.test(c))) return a + b
  if (isEmoji(last) && isEmoji(first)) {
    const start = a.lastIndexOf('\n') + 1, line = a.slice(start), lines = (t: string) => f.m.lines(t, el, el.sizePt, f.w)
    if (!start || lines(line + first) > lines(line)) return a + b
  }
  let from = a.length
  while (from > 0 && !/\s/.test(a[from - 1])) from--
  const word = a.slice(from) + /^\S+/.exec(b)![0]
  // A row of emoji and the letters after it are no such word.
  if (isEmoji(last) === isEmoji(first) && f.m.cut(word, el, el.sizePt, f.w, 1) < word.length) return a + b
  // Someone may have taken the space away at the end of the page: a sentence that goes on is no new paragraph.
  if (/^\p{Ll}/u.test(first) && !/[.!?…।]["'”’»)]*$/u.test(a.slice(-10))) return `${a} ${b}`
  const has = (s: string) => a.includes(s) || b.includes(s)
  return a + (has('\n') && !has('\n\n') ? '\n' : '\n\n') + b
}

/** The answer `elId` on page `pageId`, or undefined. */
const findAnswer = (b: Book, pageId: string, elId: string) =>
  b.pages.find((p) => p.id === pageId)?.elements.find((e): e is TextEl => e.id === elId && e.type === 'text' && e.role === 'prompt-answer')

/** The page (by id) that holds the element, or null. */
export function findElement(book: Book, elId: string): { pageId: string } | null {
  const p = book.pages.find((pg) => pg.elements.some((e) => e.id === elId))
  return p ? { pageId: p.id } : null
}

const newWritingPage = (b: Book, day: number, elements: Element[] = []): Page =>
  ({ id: crypto.randomUUID(), kind: 'content', ...stylePaper(b.theme, 'notes'), elements, day })

type Paper = Pick<Page, 'background' | 'paperColor'>
/** The small faint line over an answer, on `paper`; its place and size are given later. */
const newLine = (b: Book, paper: Paper, line: string, id: string, block: string): TextEl =>
  text(b, { x: 0, y: 0, w: 0, h: 0 }, line, 'prompt', START_PT, { id, block, align: 'left', color: fadeInk(STYLES[b.theme].ink, paperBase(paper.background, paper.paperColor), PROMPT_FADE) })
const newAnswer = (b: Book, words: string, id: string, block: string): TextEl =>
  text(b, { x: 0, y: 0, w: 0, h: 0 }, words, 'prompt-answer', START_PT, { id, block, align: 'left', color: STYLES[b.theme].ink })

/** A new prompt line and empty answer at `y` on a page with `paper`, answering at `pt`. */
function newBlock(b: Book, f: Fit, paper: Paper, side: 'left' | 'right', y: number, pt: number, prompt: string,
  ids: { block: string; prompt: string; answer: string }): { els: TextEl[]; bottom: number } {
  const els = [newLine(b, paper, prompt, ids.prompt, ids.block), newAnswer(b, '', ids.answer, ids.block)]
  const [p, a] = stacked(f, [{ key: ids.block, els }], pt, { x: safeBox(b, side).x, y })
  const h = linesMm(f, NEW_ANSWER_LINES, pt)
  return { els: [p, { ...a, box: { ...a.box, h } }], bottom: a.box.y + h }
}

/** The index of the page a day's first writing page goes after: its last that is not a friends' notes page; with only those, the one before them. */
function writingGoesAfter(b: Book, day: number): number {
  const own = b.pages.reduce((at, p, i) => (p.day === day && !isFriendsPage(p) ? i : at), -1)
  return own >= 0 ? own : b.pages.findIndex((p) => p.day === day) - 1
}
/** The bottom of a page's last block, or undefined without any. */
const bottomOf = (blocks: Block[]): number | undefined =>
  blocks.length ? Math.max(...blocks.flatMap((k) => k.els.map((e) => e.box.y + e.box.h))) : undefined

/**
 * Adds a prompt line and an empty answer for `day` under the last block of the day's last writing page, or on a new
 * writing page straight after it when there is no room; the day's first writing page goes after its last page that is
 * not a friends' notes page. A day with no pages is left as it is.
 */
export function addPrompt(day: number, prompt: string, ids: { block: string; prompt: string; answer: string }, measure?: Measure): Op {
  return (b) => {
    if (!b.pages.some((p) => p.day === day)) return b
    const f = fitOf(b, measure)
    const target = writingPagesOf(b, day).at(-1)
    let after: number
    if (target) {
      const side = sideOf(b, target.id)
      const s = safeBox(b, side)
      const under = bottomOf(blocksOf(target))
      const y = under === undefined ? s.y : under + GAP_MM
      const { els, bottom } = newBlock(b, f, target, side, y, answerPt(target), prompt, ids)
      if (bottom <= s.y + s.h) return { ...b, pages: b.pages.map((p) => (p.id === target.id ? markUsed({ ...p, elements: [...p.elements, ...els] }) : p)) }
      after = indexOfPage(b, target.id)
    } else after = writingGoesAfter(b, day)
    const page = newWritingPage(b, day)
    const side = pageSide(insertIndex(b, after))
    const { els } = newBlock(b, f, page, side, safeBox(b, side).y, START_PT, prompt, ids)
    return insertPagesAfter(after, [{ ...page, elements: els }], true)(b)
  }
}

/** Every element of the answer's block taken off the page; a page left with nothing on it is deleted. */
function removeBlock(b: Book, pageId: string, answer: TextEl): Book {
  const gone = (e: Element) => e.id === answer.id || (answer.block !== undefined && e.type === 'text' && e.block === answer.block)
  let emptied = false
  const pages = b.pages.map((p) => {
    if (p.id !== pageId) return p
    const elements = p.elements.filter((e) => !gone(e))
    emptied = elements.length === 0
    return markUsed({ ...p, elements })
  })
  const out = { ...b, pages }
  return emptied ? deletePage(pageId)(out) : out
}

/**
 * Ends typing in an answer: blank text (or Escape, `null`, on a never-written answer) removes its block; Escape on a
 * written answer changes nothing; other text is stored and the page restacked, also when it is stored already, as a drawer
 * does while it is typed.
 */
export function finishAnswer(pageId: string, answerId: string, value: string | null, measure?: Measure): Op {
  return (b) => {
    const answer = findAnswer(b, pageId, answerId)
    if (!answer) return b
    if (value === null) return answer.text.trim() === '' ? removeBlock(b, pageId, answer) : b
    if (value.trim() === '') return removeBlock(b, pageId, answer)
    const set = { ...b, pages: b.pages.map((p) => (p.id === pageId ? { ...p, elements: p.elements.map((e) => (e.id === answerId ? { ...answer, text: value } : e)) } : p)) }
    return restack(set, pageId, [], fitOf(b, measure))
  }
}

/** The ids of the blocks on the pages. */
const keysOn = (pages: Page[]): Set<string> => new Set(pages.flatMap((p) => p.elements.flatMap((e) => (isBlockText(e) && e.block !== undefined ? [e.block] : []))))

/** `lead`, blocks moved here from a page before, in front of the page's own; words of a part that goes on here go to the front of its piece. */
function withLead(f: Fit, lead: Block[], own: Block[]): Block[] {
  const mine = own.slice()
  const front = lead.filter((k) => {
    const at = mine.findIndex((o) => o.key === k.key)
    if (at < 0) return true
    const isAnswer = (e: TextEl) => e.role === 'prompt-answer'
    const words = k.els.find(isAnswer), here = mine[at].els.find(isAnswer)
    // The answer that moves here keeps its id, by which the editor finds what is being written.
    const els = words && here ? [{ ...here, id: words.id, text: rejoin(f, words.text, here.text, here) }] : [words ?? here].filter((e) => e !== undefined)
    mine[at] = { ...mine[at], els: [...k.els.filter((e) => !isAnswer(e)), ...mine[at].els.filter((e) => !isAnswer(e)), ...els] }
    return false
  })
  return [...front, ...mine]
}

/** A block in two: its lines over the answer and as many of its words as go in `room`, and the rest; null when that is less than `least` lines. */
function splitBlock(f: Fit, k: Block, pt: number | null, room: number, least: number, restKey: string): [Block, Block | null] | null {
  const answer = k.els.find((e) => e.role === 'prompt-answer')
  if (!answer) return null
  const heads = k.els.filter((e) => e !== answer), size = sizeAt(answer, pt)
  const lines = linesIn(f, size, room - heads.reduce((sum, e) => sum + textH(f, e.text, e, sizeAt(e, pt)) + INNER_GAP_MM, 0))
  if (lines < least && least > 1) return null
  const [first, rest] = splitText(f, answer.text, answer, size, Math.max(1, lines))
  return [
    { ...k, els: [...heads, { ...answer, text: first }] },
    rest ? { key: restKey, els: [{ ...answer, id: crypto.randomUUID(), block: restKey, text: rest }] } : null,
  ]
}

/**
 * Stacks the page's blocks (`lead` first: blocks moved here from the page before) from the top of the safe area at the
 * largest size from 14 pt to 10 pt at which they all fit. What does not fit at 10 pt moves, whole blocks in order, to the
 * front of the day's next writing page (made straight after if there is none), which is restacked the same way; only an
 * answer taller than a page is split, its rest a block of its own. Other elements stay where they are.
 *
 * A page with a piece of a part that runs on over pages keeps its sizes, so that a long diary has one, and when it is too
 * full that part hands its last words to the front of its next piece. `sizes`: every page keeps them, 'kept', or those do where
 * all still fits, 'fitting'. Then only the letters are other ones, and a page that was arranged by hand is not touched: what
 * would go on to it gets a page of its own before it.
 */
function restack(b: Book, pageId: string, lead: Block[], f: Fit, sizes?: 'kept' | 'fitting'): Book {
  let out = restackPage(b, pageId, lead, f, sizes)
  while (out.next) out = restackPage(out.book, out.next.pageId, out.next.lead, f, sizes)
  return out.book
}

/** One page of `restack`; `next` is the page to go on with, and the blocks that move there. */
function restackPage(b: Book, pageId: string, lead: Block[], f: Fit, sizes?: 'kept' | 'fitting'): { book: Book; next?: { pageId: string; lead: Block[] } } {
  const page = b.pages.find((p) => p.id === pageId)!
  const s = safeBox(b, sideOf(b, pageId))
  const day = page.day!
  const elsewhere = keysOn(writingPagesOf(b, day).filter((p) => p.id !== pageId))
  const runs = (k: Block) => elsewhere.has(k.key)

  const own = blocksOf(page)
  const blocks = withLead(f, lead, own)
  const asTheyAre = sizes === 'kept' || blocks.some(runs) || (sizes === 'fitting' && fitting(f, blocks, null).count === blocks.length)
  const pt = asTheyAre ? null : sizeFor(f, blocks, MIN_PT) ?? MIN_PT
  const { count, used } = fitting(f, blocks, pt)
  const kept = blocks.slice(0, count)
  let moved = blocks.slice(count)
  if (moved.length && (!count || runs(moved[0]))) {
    const [first, ...others] = moved
    const room = f.h - used - (count ? GAP_MM : 0)
    const parts = splitBlock(f, first, pt, room, count ? RUN_ON_LINES : 1, runs(first) ? first.key : crypto.randomUUID())
    if (parts) { kept.push(parts[0]); moved = parts[1] ? [parts[1], ...others] : others }
    else if (!count) { kept.push(first); moved = others }
  }

  const placed = new Map(stacked(f, kept, pt, s).map((e) => [e.id, e]))
  const oldIds = new Set(page.elements.map((e) => e.id))
  const gone = new Set(own.flatMap((k) => k.els.map((e) => e.id)).filter((id) => !placed.has(id)))
  const elements: Element[] = [
    ...page.elements.filter((e) => !gone.has(e.id)).map((e) => placed.get(e.id) ?? e),
    ...[...placed.values()].filter((e) => !oldIds.has(e.id)), // blocks moved here from the page before
  ]
  let out: Book = { ...b, pages: b.pages.map((p) => (p.id === pageId ? markUsed({ ...p, elements }) : p)) }
  if (!moved.length) return { book: out }

  const at = indexOfPage(out, pageId)
  const later = writingPagesOf({ ...out, pages: out.pages.slice(at + 1) }, day)
  // Words of one part go to its next piece, also when a page was put in between.
  let next = (moved.length === 1 ? later.find((p) => keysOn([p]).has(moved[0].key)) : undefined) ?? later[0]
  if (!next || (sizes && !isStacked(out, next))) {
    next = newWritingPage(out, day)
    out = insertPagesAfter(at, [next], true)(out)
  }
  return { book: out, next: { pageId: next.id, lead: moved } }
}

/** Whether a page's writing stands as `restack` leaves it, whatever its boxes' heights: nothing was moved, turned or made narrower by hand. */
function isStacked(b: Book, p: Page): boolean {
  const near = (a: number, z: number) => Math.abs(a - z) < 0.1
  const s = safeBox(b, sideOf(b, p.id)), other = safeBox(b, sideOf(b, p.id) === 'left' ? 'right' : 'left')
  let y = s.y
  return blocksOf(p).every((k, i) => k.els.every((e, j) => {
    y += j ? INNER_GAP_MM : i ? GAP_MM : 0
    const here = !e.rotation && near(e.box.y, y) && near(e.box.w, s.w) && (near(e.box.x, s.x) || near(e.box.x, other.x))
    y = e.box.y + e.box.h
    return here
  }))
}

/** Tells whether a text has another font, size or weight than on the writing pages of `before`. */
function lettersOf(before: Book): (e: Element) => boolean {
  const old = new Map<string, TextEl>()
  for (const p of before.pages) if (isWritingPage(p)) for (const e of p.elements) if (isBlockText(e)) old.set(e.id, e)
  return (e) => {
    const was = isBlockText(e) && old.get(e.id)
    return !!was && (was.font !== e.font || was.sizePt !== e.sizePt || !!was.bold !== !!e.bold)
  }
}
/** Whether the writing is in other letters in `after`: only then may its pages have to be laid out again. */
export const otherLetters = (before: Book, after: Book): boolean => {
  const other = lettersOf(before)
  return before !== after && after.pages.some((p) => isWritingPage(p) && p.elements.some(other))
}

/**
 * After a change of the letters: lays out again the writing pages whose texts have another font, size or weight than in
 * `before`, so that they stay on the page. The sizes stay as they are; after a change of the whole book's style, a page that is
 * then too full may get smaller ones, as when it is edited. A page where something was moved by hand is left alone, also
 * when one before it gets too full.
 */
export function relayWriting(before: Book, measure?: Measure): Op {
  return (b) => {
    const other = lettersOf(before), f = fitOf(b, measure)
    return b.pages.filter((p) => isWritingPage(p) && p.elements.some(other) && isStacked(b, p))
      .reduce((out, p) => restack(out, p.id, [], f, before.theme === b.theme ? 'kept' : 'fitting'), b)
  }
}

// ---- Pasting a diary: whole parts onto the writing pages ----

/** The day's answers that hold words, in reading order; a part that runs on over pages is one answer on each. */
export const writtenAnswers = (book: Book, day: number): string[] =>
  writingPagesOf(book, day).flatMap((p) => blocksOf(p).flatMap((k) => k.els.flatMap((e) => (e.role === 'prompt-answer' && e.text.trim() ? [e.text] : []))))

/** A part of a pasted diary: the day it goes to, its small faint line ('' for none) and its words. */
export interface WritingPart { day: number; line: string; text: string }

/**
 * Adds each part to its day's writing pages, after what they hold, in the order given. When all of a day's parts fit on its
 * last writing page (or a new one) at 14 to 12 pt, they are set as large as fits, together with what is there. Otherwise what
 * is there stays as it is and the parts follow from under it at 12 pt, running on over new pages. Days without pages, and
 * parts without words, are left out; a part with only a line has that as its words.
 */
export function addWriting(parts: WritingPart[], measure?: Measure): Op {
  return (b) => {
    const byDay = new Map<number, { line: string; text: string }[]>()
    for (const { day, line, text } of parts) {
      const title = line.trim(), words = text.trim()
      if (title || words) byDay.set(day, [...(byDay.get(day) ?? []), words ? { line: title, text: words } : { line: '', text: title }])
    }
    const f = fitOf(b, measure)
    return [...byDay].reduce((out, [day, mine]) => addToDay(out, day, mine, f), b)
  }
}

function addToDay(b: Book, day: number, parts: { line: string; text: string }[], f: Fit): Book {
  if (!b.pages.some((p) => p.day === day)) return b
  const pages = writingPagesOf(b, day), target = pages.at(-1)
  const after = target ? indexOfPage(b, target.id) : writingGoesAfter(b, day)
  const side = (i: number) => safeBox(b, pageSide(insertIndex(b, after) + i))
  const blockOf = (paper: Paper, { line, text }: { line: string; text: string }, key = crypto.randomUUID()): Block =>
    ({ key, els: [...(line ? [newLine(b, paper, line, crypto.randomUUID(), key)] : []), newAnswer(b, text, crypto.randomUUID(), key)] })
  const paper = target ?? newWritingPage(b, day)
  const there = target ? blocksOf(target) : []

  // A page with a piece of a longer part keeps its size, as when it is edited.
  const before = keysOn(pages.slice(0, -1))
  if (!there.some((k) => before.has(k.key))) {
    const all = [...there, ...parts.map((p) => blockOf(paper, p))], pt = sizeFor(f, all, PASTED_PT)
    if (pt !== null) {
      const els = stacked(f, all, pt, target ? safeBox(b, sideOf(b, target.id)) : side(0)), byId = new Map(els.map((e) => [e.id, e]))
      if (!target) return insertPagesAfter(after, [newWritingPage(b, day, els)], true)(b)
      const old = target.elements.map((e) => { const e2 = byId.get(e.id); byId.delete(e.id); return e2 ?? e })
      return { ...b, pages: b.pages.map((p) => (p === target ? markUsed({ ...p, elements: [...old, ...byId.values()] }) : p)) }
    }
  }

  const s = safeBox(b, 'right') // as high on either side
  const added: TextEl[] = [], fresh: TextEl[][] = []
  let y = (bottomOf(there) ?? s.y - GAP_MM) + GAP_MM, empty = !there.length
  if (!target) fresh.push([])
  const turn = () => { fresh.push([]); y = s.y; empty = true }
  for (const part of parts) {
    const key = crypto.randomUUID()
    for (let { line, text } = part; text;) {
      const onto = fresh.at(-1)
      const block = blockOf(onto ? newWritingPage(b, day) : paper, { line, text }, key)
      const room = s.y + s.h - y
      const whole = blockH(f, block, PASTED_PT, room) <= room + 1e-6
      const split = whole ? ([block, null] as const) : splitBlock(f, block, PASTED_PT, room, empty ? 1 : RUN_ON_LINES, key)
      if (!split) { turn(); continue }
      const els = stacked(f, [split[0]], PASTED_PT, { x: onto ? side(fresh.length - 1).x : safeBox(b, sideOf(b, target!.id)).x, y })
      ;(onto ?? added).push(...els)
      y = els.at(-1)!.box.y + els.at(-1)!.box.h + GAP_MM
      empty = false
      line = ''
      text = split[1]?.els[0].text ?? ''
      if (text) turn()
    }
  }
  const out = added.length ? { ...b, pages: b.pages.map((p) => (p === target ? markUsed({ ...p, elements: [...p.elements, ...added] }) : p)) } : b
  return insertPagesAfter(after, fresh.map((els) => newWritingPage(b, day, els)), true)(out)
}
