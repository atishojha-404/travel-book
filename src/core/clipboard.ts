// Copying things on a page: what a copy of each kind is, and where it lands. A copy is the person's own thing: the app
// finds its own by their role, and changes, replaces or removes them by it, so a copy has none. The table is in
// docs/superpowers/specs/2026-12-28-arrange-items-design.md.
import { around, meets, seenBox } from './arrange'
import { coverTapeId } from './coverTape'
import { isBackText, partOfText } from './backRoles'
import { langOf, type LangId } from './lang'
import { rewriteElement } from './language'
import { refitWords } from './layout/coverWords'
import { isPanoramaHalf } from './layout/panorama'
import { pageSide } from './layout/spreads'
import { uid, markUsed, type Book, type Box, type Element, type Mm, type Page } from './model'
import { forSide, type Op } from './ops'
import { LIMITS } from './serialize'
import { isOwnStamp, ownStampId } from './stack'
import { safeBox } from './units'

/** What was copied, as it was on its page. */
export interface Clip {
  elements: readonly Element[]
  /** The page it was on. */
  from: Pick<Page, 'id' | 'kind' | 'day'> & { side: 'left' | 'right' }
  /** It was taken away from there: put back, it is the same thing again. */
  cut: boolean
  /** What the book was called and its language then: the app's words follow both. */
  title: string
  lang: LangId
  /** Of a cut: the ids of the things with a role that were left in the book, and how many of these were photos beside it. */
  left: ReadonlySet<string>
  photos: number
  /** The uploaded pictures of its stickers: Undo may have taken them out of the book. */
  stickers: Book['userStickers']
}

/** How far (mm) a copy is from what it would hide. */
export const BESIDE_MM = 5
/** As near as this (mm), one thing hides another of its size. */
const HIDES_MM = 2

const without = <T extends object, K extends string>(o: T, ...keys: K[]): T => {
  const out = { ...o } as Record<string, unknown>
  for (const k of keys) delete out[k]
  return out as T
}

/** Whether there is anything of it to copy: an empty text shows nothing. */
const shows = (e: Element): boolean => e.type !== 'text' || e.text.trim() !== ''

/** The person's own copy of an element, but for its id. */
function ownCopy(b: Book, e: Element, side: 'left' | 'right'): Element {
  switch (e.type) {
    case 'photo': {
      if (e.panorama) return { ...without(e, 'panorama', 'role', 'tapeId'), box: onOnePage(b, e.box, side), rotation: 0 }
      return e.role === 'crew-face' ? { ...without(e, 'role', 'tapeId'), frame: 'round' } : without(e, 'role', 'tapeId')
    }
    case 'text': return without(e, 'role', 'noteBy', 'block', 'part', 'label')
    case 'doodle': return without(e, 'role')
    default: return e
  }
}

/** The shape of a photo across both pages, as large as the safe area takes it. */
function onOnePage(b: Book, { w, h }: Box, side: 'left' | 'right'): Box {
  const s = safeBox(b, side), k = Math.min(s.w / w, s.h / h)
  return { x: s.x + (s.w - w * k) / 2, y: s.y + (s.h - h * k) / 2, w: w * k, h: h * k }
}

/** What can be cut: not a photo across both pages. */
export const canCut = (e: Element): boolean => !isPanoramaHalf(e)

/** The things as copied; null when nothing of them is to be seen. */
export function copyElements(b: Book, pageId: string, ids: readonly string[], cut = false): Clip | null {
  const i = b.pages.findIndex((p) => p.id === pageId), page = b.pages[i]
  if (!page) return null
  // A cut cover photo comes back in front of all, away from its tape.
  const tapeId = cut ? coverTapeId(b, page) : undefined
  const elements = page.elements.filter((e) => ids.includes(e.id) && (cut ? canCut(e) : shows(e)))
    .map((e) => (tapeId !== undefined && e.type === 'photo' && e.role === 'cover-hero' ? { ...e, tapeId } : e))
  if (!elements.length) return null
  const used = new Set(elements.flatMap((e) => (e.type === 'sticker' && e.stickerId.startsWith('user:') ? [e.stickerId.slice(5)] : [])))
  const taken = new Set(elements.map((e) => e.id))
  const left = new Set(cut ? b.pages.flatMap((p) => p.elements.filter((e) => roleOf(e) && !taken.has(e.id)).map((e) => e.id)) : [])
  const shown = elements.find((e) => e.type === 'photo' && roleOf(e)), photos = shown ? page.elements.filter((e) => left.has(e.id) && isSameThing(shown, e)).length : 0
  return { elements, cut, title: b.title, lang: langOf(b), left, photos, from: { id: page.id, kind: page.kind, day: page.day, side: pageSide(i) }, stickers: b.userStickers.filter((s) => used.has(s.id)) }
}

/** What the app knows it by, a collage's photos all being alike; undefined for a thing of the person's own. */
function roleOf(e: Element): string | undefined {
  if (e.type === 'stamp') return !isOwnStamp(e) && (e.said?.key === 'crewStamp' || e.lines[0] === 'CREW') ? 'crew-stamp' : undefined
  if (!('role' in e) || !e.role) return undefined
  return e.role === 'cover-extra' ? 'cover-hero' : e.role
}
/** Whether the app takes both for the same thing: the notes of one friend, the same line of the back, parts of one prompt. */
const isSameThing = (a: Element, z: Element): boolean => roleOf(a) === roleOf(z)
  && (a.type !== 'text' || z.type !== 'text' || (a.noteBy === z.noteBy && a.block === z.block && (!isBackText(a) || !isBackText(z) || partOfText(a) === partOfText(z))))

/**
 * Whether something else has the part this cut thing had: one of its role that was not there when it was cut, on its page,
 * for a day on any page of it and for a friend's note in the whole book. Photos the app lays out together are
 * laid out anew also when one of those left is gone.
 */
function isReplaced(b: Book, clip: Clip, e: Element): boolean {
  if (!roleOf(e)) return false
  const wide = e.type === 'text' && e.role === 'friend-note'
  const now = b.pages.filter((p) => wide || (p.kind === clip.from.kind && p.day === clip.from.day)).flatMap((p) => p.elements)
  if (now.some((o) => isSameThing(e, o) && !clip.left.has(o.id) && !clip.elements.some((c) => c.id === o.id))) return true
  return e.type === 'photo' && e.role !== 'crew-face' && clip.photos > now.filter((o) => isSameThing(e, o) && clip.left.has(o.id)).length
}

/** The cut thing as the book has it now: a title by the book's name, fitted to it. */
function asNow(b: Book, clip: Clip, e: Element, old: Element, pageId: string): Element {
  const now = e.type === 'text' && e.role === 'title' && clip.from.kind === 'cover' && clip.title !== b.title ? { ...e, text: b.title } : e
  if (now.type !== 'text' || old.type !== 'text' || now.text === old.text) return now
  const as = (it: Element): Book => ({ ...b, pages: b.pages.map((p) => (p.id === pageId ? { ...p, elements: [...p.elements, it] } : p)) })
  return refitWords({ ...as(old), title: clip.title }, as(now)).pages.find((p) => p.id === pageId)!.elements.at(-1)!
}

const hides = (a: Element, z: Element): boolean => {
  const near = (p: number, q: number) => Math.abs(p - q) < HIDES_MM
  return near(a.box.x, z.box.x) && near(a.box.y, z.box.y) && near(a.box.w, z.box.w) && near(a.box.h, z.box.h) && Math.abs(a.rotation - z.rotation) < 5 && meets(a, z)
}
const moved = (e: Element, dx: Mm, dy: Mm): Element => (dx || dy ? { ...e, box: { ...e.box, x: e.box.x + dx, y: e.box.y + dy } } : e)
const within = (a: Box, z: Box): boolean => a.x >= z.x - 1e-6 && a.y >= z.y - 1e-6 && a.x + a.w <= z.x + z.w + 1e-6 && a.y + a.h <= z.y + z.h + 1e-6

/** The things moved together so that they hide none of `on`, inside the safe area where they can be. */
function besides(b: Book, els: Element[], on: Element[], side: 'left' | 'right'): Element[] {
  const free = (dx: Mm, dy: Mm) => !els.some((e) => { const m = moved(e, dx, dy); return on.some((o) => hides(m, o)) })
  if (free(0, 0)) return els
  const all = around(els.map(seenBox)), safe = safeBox(b, side)
  const at = (dx: Mm, dy: Mm): Box => ({ ...all, x: all.x + dx, y: all.y + dy })
  const middleOn = (m: Box) => within({ x: m.x + m.w / 2, y: m.y + m.h / 2, w: 0, h: 0 }, { x: 0, y: 0, w: b.trim.w, h: b.trim.h })
  let far: [Mm, Mm] | null = null
  // One way as long as there is room: copies then lie in a row.
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    for (let n = 1; n <= 40; n++) {
      const dx = sx * n * BESIDE_MM, dy = sy * n * BESIDE_MM
      if (!free(dx, dy)) continue
      if (within(at(dx, dy), safe)) return els.map((e) => moved(e, dx, dy))
      if (!far && middleOn(at(dx, dy))) far = [dx, dy]
    }
  }
  const [dx, dy] = far ?? [BESIDE_MM, BESIDE_MM]
  return els.map((e) => moved(e, dx, dy))
}

/** The things together brought back when none of them would be on the page (its size may have changed). */
function ontoPage(b: Book, els: Element[]): Element[] {
  const page: Box = { x: 0, y: 0, w: b.trim.w, h: b.trim.h }
  const seen = els.map(seenBox), middle = (s: Box) => within({ x: s.x + s.w / 2, y: s.y + s.h / 2, w: 0, h: 0 }, page)
  if (seen.some(middle)) return els
  const all = around(seen), to = (at: Mm, size: Mm, room: Mm) => (size >= room ? (room - size) / 2 : Math.min(room - size, Math.max(0, at)))
  return els.map((e) => moved(e, to(all.x, all.w, page.w) - all.x, to(all.y, all.h, page.h) - all.y))
}

/** Why a paste can't be. */
export type NoPaste = 'nothing' | 'full'

/** The things as they go on a page, or why they can't. Each call gives new ids. */
export function pasted(b: Book, clip: Clip, pageId: string): Element[] | NoPaste {
  const i = b.pages.findIndex((p) => p.id === pageId), page = b.pages[i]
  if (!page) return 'nothing'
  const side = pageSide(i), known = new Set(b.photos.map((p) => p.id)), lang = langOf(b)
  const taken = clip.cut && page.kind === clip.from.kind && page.day === clip.from.day ? new Set(b.pages.flatMap((p) => p.elements.map((e) => e.id))) : null
  // A writing prompt and its answer belong together on their page.
  const same = (e: Element) => !taken!.has(e.id) && !isReplaced(b, clip, e) && (page.id === clip.from.id || !(e.type === 'text' && e.block))
  const els = clip.elements.filter((e) => e.type !== 'photo' || known.has(e.photoId)).flatMap((e): Element[] => {
    const said = clip.lang === lang ? e : rewriteElement(e, clip.lang, lang)
    const at = side === clip.from.side || isPanoramaHalf(e) ? said : forSide(b, said, side)
    if (taken && same(e)) return [asNow(b, clip, at, e, page.id)]
    const own = ownCopy(b, at, side), id = uid()
    return shows(e) ? [{ ...own, id: e.type === 'stamp' && (roleOf(e) || isOwnStamp(e)) ? ownStampId(id) : id }] : []
  })
  if (!els.length) return 'nothing'
  if (page.elements.length + els.length > LIMITS.elementsPerPage) return 'full'
  return besides(b, ontoPage(b, els), page.elements, side)
}

/** Puts things made by `pasted` in front on a page, with the pictures of their stickers. */
export const pasteElements = (pageId: string, els: readonly Element[], stickers: Book['userStickers'] = []): Op => (b) => {
  const i = b.pages.findIndex((p) => p.id === pageId)
  if (i < 0 || !els.length) return b
  const pages = b.pages.slice()
  pages[i] = markUsed({ ...pages[i], elements: [...pages[i].elements, ...els] })
  const lost = stickers.filter((s) => !b.userStickers.some((u) => u.id === s.id))
  return { ...b, pages, ...(lost.length ? { userStickers: [...b.userStickers, ...lost] } : {}) }
}
