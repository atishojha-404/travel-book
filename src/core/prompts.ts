// Writing prompts: the questions offered for a day, which pages and prompts a book already has, and the ops that
// add a prompt block to a day's writing page and restack it when an answer is finished.
import { mostCommonPlace } from './dayPlace'
import { highestAlt } from './dayLine'
import { inTheAir } from './flight'
import { groupByDay, type MediaItem } from './media'
import { estimateTextHeightMm, text } from './layout/diary'
import { pageSide } from './layout/spreads'
import { glyphEmFor, splitNote } from './friendNotes'
import type { Book, Element, Page } from './model'
import { markUsed } from './model'
import { deletePage, insertIndex, insertPagesAfter, type Op } from './ops'
import { paperBase } from './paper'
import { STYLES, fadeInk, stylePaper } from './styles'
import { widerBy } from './textLook'
import { safeBox } from './units'
import { sunLabel } from './sun'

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
/** One prompt block: its text elements in stacking order (the prompt line, then the answer). */
interface Block { key: string; els: TextEl[] }

const START_PT = 14
const MIN_PT = 10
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
const lineMm = (pt: number, w: number, gem: number) => estimateTextHeightMm('x', pt, w, gem)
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

/** A new prompt line and empty answer at `y` on a page with `paper`, answering at `pt`. */
function newBlock(b: Book, paper: Pick<Page, 'background' | 'paperColor'>, side: 'left' | 'right', y: number, pt: number, prompt: string,
  ids: { block: string; prompt: string; answer: string }): { els: TextEl[]; bottom: number } {
  const { x, w } = safeBox(b, side)
  const gem = glyphEmFor(b)
  const ink = STYLES[b.theme].ink
  const ph = estimateTextHeightMm(prompt, pt - PROMPT_SMALLER, w, gem)
  const ah = NEW_ANSWER_LINES * lineMm(pt, w, gem)
  const p = text(b, { x, y, w, h: ph }, prompt, 'prompt', pt - PROMPT_SMALLER,
    { id: ids.prompt, block: ids.block, sizePt: pt - PROMPT_SMALLER, align: 'left', color: fadeInk(ink, paperBase(paper.background, paper.paperColor), PROMPT_FADE) })
  const ay = y + ph + INNER_GAP_MM
  const a = text(b, { x, y: ay, w, h: ah }, '', 'prompt-answer', pt, { id: ids.answer, block: ids.block, sizePt: pt, align: 'left', color: ink })
  return { els: [p, a], bottom: ay + ah }
}

/**
 * Adds a prompt line and an empty answer for `day` under the last block of the day's last writing page, or on a new
 * writing page straight after it when there is no room; the day's first writing page goes after its last page that is
 * not a friends' notes page. A day with no pages is left as it is.
 */
export function addPrompt(day: number, prompt: string, ids: { block: string; prompt: string; answer: string }): Op {
  return (b) => {
    if (!b.pages.some((p) => p.day === day)) return b
    const target = writingPagesOf(b, day).at(-1)
    let after: number
    if (target) {
      const side = sideOf(b, target.id)
      const s = safeBox(b, side)
      const blocks = blocksOf(target)
      const y = blocks.length ? Math.max(...blocks.flatMap((k) => k.els.map((e) => e.box.y + e.box.h))) + GAP_MM : s.y
      const { els, bottom } = newBlock(b, target, side, y, answerPt(target), prompt, ids)
      if (bottom <= s.y + s.h) return { ...b, pages: b.pages.map((p) => (p.id === target.id ? markUsed({ ...p, elements: [...p.elements, ...els] }) : p)) }
      after = indexOfPage(b, target.id)
    } else {
      // After the day's last page that is not a friends' notes page; a day of only friends' notes pages: before them.
      const own = b.pages.reduce((at, p, i) => (p.day === day && !isFriendsPage(p) ? i : at), -1)
      after = own >= 0 ? own : b.pages.findIndex((p) => p.day === day) - 1
    }
    const page = newWritingPage(b, day)
    const side = pageSide(insertIndex(b, after))
    const { els } = newBlock(b, page, side, safeBox(b, side).y, START_PT, prompt, ids)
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
 * written answer changes nothing; other text is stored and the page restacked.
 */
export function finishAnswer(pageId: string, answerId: string, value: string | null): Op {
  return (b) => {
    const answer = findAnswer(b, pageId, answerId)
    if (!answer) return b
    if (value === null) return answer.text.trim() === '' ? removeBlock(b, pageId, answer) : b
    if (value.trim() === '') return removeBlock(b, pageId, answer)
    const set = { ...b, pages: b.pages.map((p) => (p.id === pageId ? { ...p, elements: p.elements.map((e) => (e.id === answerId ? { ...answer, text: value } : e)) } : p)) }
    return restack(set, pageId, null)
  }
}

/**
 * Stacks the page's blocks (`lead` first, when given: blocks moved here from the page before) from the top of the safe
 * area at the largest size from 14 pt to 10 pt at which they all fit. What does not fit at 10 pt moves, whole blocks
 * in order, to the front of the day's next writing page (made straight after if there is none), which is restacked
 * the same way. Other elements stay where they are.
 */
function restack(b: Book, pageId: string, lead: Block[] | null): Book {
  const page = b.pages.find((p) => p.id === pageId)!
  const s = safeBox(b, sideOf(b, pageId))
  const gem = glyphEmFor(b)
  const elH = (e: TextEl, pt: number) => (e.role === 'prompt'
    ? estimateTextHeightMm(e.text, pt - PROMPT_SMALLER, s.w, gem * widerBy(e))
    : Math.max(estimateTextHeightMm(e.text, pt, s.w, gem * widerBy(e)), lineMm(pt, s.w, gem)))
  const blockH = (k: Block, pt: number) => k.els.reduce((sum, e, i) => sum + (i ? INNER_GAP_MM : 0) + elH(e, pt), 0)
  const stackH = (ks: Block[], pt: number) => ks.reduce((sum, k, i) => sum + (i ? GAP_MM : 0) + blockH(k, pt), 0)

  let blocks = [...(lead ?? []), ...blocksOf(page)]
  let pt = START_PT
  while (pt > MIN_PT && stackH(blocks, pt) > s.h) pt--
  let keep = blocks.length
  while (keep > 0 && stackH(blocks.slice(0, keep), pt) > s.h) keep--
  if (keep === 0) {
    // The first block alone is taller than a page: split its answer, the rest carried on as prompt-less blocks.
    const [first, ...others] = blocks
    const answer = first.els.find((e) => e.role === 'prompt-answer')
    const heads = first.els.filter((e) => e !== answer)
    const cap = s.h - heads.reduce((sum, e) => sum + elH(e, MIN_PT) + INNER_GAP_MM, 0)
    const parts = answer ? splitNote(answer.text, '', cap, s.w, gem * widerBy(answer)) : []
    if (answer && parts.length > 1) {
      const more = parts.slice(1).map((t): Block => {
        const key = crypto.randomUUID()
        return { key, els: [{ ...answer, id: crypto.randomUUID(), block: key, text: t }] }
      })
      blocks = [{ ...first, els: [...heads, { ...answer, text: parts[0] }] }, ...more, ...others]
    }
    keep = 1
  }
  const kept = blocks.slice(0, keep), moved = blocks.slice(keep)

  const placed = new Map<string, TextEl>()
  let y = s.y
  kept.forEach((k, i) => {
    if (i) y += GAP_MM
    k.els.forEach((e, j) => {
      if (j) y += INNER_GAP_MM
      const h = elH(e, pt)
      placed.set(e.id, { ...e, box: { ...e.box, x: s.x, y, w: s.w, h }, sizePt: e.role === 'prompt' ? pt - PROMPT_SMALLER : pt })
      y += h
    })
  })
  const oldIds = new Set(page.elements.map((e) => e.id))
  const movedIds = new Set(moved.flatMap((k) => k.els.map((e) => e.id)))
  const elements: Element[] = [
    ...page.elements.filter((e) => !movedIds.has(e.id)).map((e) => placed.get(e.id) ?? e),
    ...[...placed.values()].filter((e) => !oldIds.has(e.id)), // blocks moved here from the page before
  ]
  let out: Book = { ...b, pages: b.pages.map((p) => (p.id === pageId ? markUsed({ ...p, elements }) : p)) }
  if (!moved.length) return out

  const day = page.day!
  const at = indexOfPage(out, pageId)
  let next = writingPagesOf(out, day).find((p) => indexOfPage(out, p.id) > at)
  if (!next) {
    next = newWritingPage(out, day)
    out = insertPagesAfter(at, [next], true)(out)
  }
  return restack(out, next.id, moved)
}
