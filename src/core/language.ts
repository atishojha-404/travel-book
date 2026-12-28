// The book language setting: changing it rewrites exactly the app-written words the person has not changed.
// Each such value records what it said (a `Said`); a value whose text still equals the old language's rendering
// is rewritten in the new one, any other loses its record so later changes leave it alone. Nothing moves.
import { langOf, say, type LangId, type Said } from './lang'
import { isBackText, partOfRecord } from './backRoles'
import { refitWords } from './layout/coverWords'
import type { BackChoice, Book, Element, Page, PhotoLook } from './model'
import type { Op } from './ops'

/** The text of `s` in the book's language: what a writer puts in the book and records next to it. */
export const rendered = (book: Book, s: Said): string => say(langOf(book), s)

type Rewrite = { text: string } | null
/** The value in `to` when `current` is still the app's `from` rendering of `s`; null when the person changed it. */
const rewrite = (current: string, s: Said, from: LangId, to: LangId): Rewrite =>
  current === say(from, s) ? { text: say(to, s) } : null

function without<T extends object, K extends keyof T>(o: T, k: K): Omit<T, K> {
  const { [k]: _drop, ...rest } = o
  void _drop
  return rest
}

/** One element with its recorded values in `to`; the same element when it records nothing. */
export function rewriteElement(e: Element, from: LangId, to: LangId): Element {
  switch (e.type) {
    case 'text': {
      if (!e.said) return e
      const r = rewrite(e.text, e.said, from, to)
      if (r) return r.text === e.text ? e : { ...e, text: r.text }
      // A line of the back cover is still known as its part.
      const part = isBackText(e) ? e.part ?? partOfRecord(e.said) : undefined
      return { ...without(e, 'said'), ...(part ? { part } : {}) }
    }
    case 'stamp': {
      if (!e.said) return e
      const r = rewrite(e.lines.join('\n'), e.said, from, to)
      if (!r) return without(e, 'said')
      return r.text === e.lines.join('\n') ? e : { ...e, lines: r.text.split('\n') }
    }
    case 'photo':
    case 'qr': {
      if (!e.captionSaid) return e
      const current = e.caption ?? ''
      const r = rewrite(current, e.captionSaid, from, to)
      if (!r) return without(e, 'captionSaid') as Element
      return r.text === current ? e : { ...e, caption: r.text }
    }
    case 'piece': {
      if (!e.fieldsSaid) return e
      let fields = e.fields
      const kept: Record<string, Said> = {}
      let forgot = false
      for (const [key, s] of Object.entries(e.fieldsSaid)) {
        const r = rewrite(e.fields[key] ?? '', s, from, to)
        if (!r) { forgot = true; continue }
        kept[key] = s
        if (r.text !== (e.fields[key] ?? '')) fields = { ...fields, [key]: r.text }
      }
      if (!forgot && fields === e.fields) return e
      const base = forgot ? without(e, 'fieldsSaid') : e
      return { ...base, fields, ...(Object.keys(kept).length ? { fieldsSaid: kept } : {}) }
    }
    default: return e
  }
}

function rewritePage(p: Page, from: LangId, to: LangId): Page {
  let changed = false
  const elements = p.elements.map((e) => {
    const n = rewriteElement(e, from, to)
    if (n !== e) changed = true
    return n
  })
  return changed ? { ...p, elements } : p
}

/** A cover's choice with the captions it remembers in `to`. */
function rewriteLooks<C extends BackChoice>(c: C, from: LangId, to: LangId): C {
  if (!Object.values(c.photoLooks ?? {}).some((l) => l.captionSaid)) return c
  const looks = Object.entries(c.photoLooks ?? {}).map(([id, l]): [string, PhotoLook] => {
    if (!l.captionSaid) return [id, l]
    const r = rewrite(l.caption ?? '', l.captionSaid, from, to)
    return [id, r ? { ...l, caption: r.text } : without(l, 'captionSaid')]
  })
  return { ...c, photoLooks: Object.fromEntries(looks) }
}

/** The back's choice with the captions of a strip that is put away in `to`. */
const rewriteStrip = (c: BackChoice, from: LangId, to: LangId): BackChoice =>
  (c.keptStrip ? { ...c, keptStrip: c.keptStrip.map((e) => rewriteElement(e, from, to)) } : c)

/**
 * Change the book language in one Op: recorded values still as the app wrote them are rewritten, edited ones keep
 * their text and lose their record. Only recorded values and `book.lang` change (absent for English); nothing is
 * moved, resized or laid out but the cover's dates, which are fitted to their new words, and `langReady` is left as it is. The current language returns the same book.
 */
export const setLanguage = (lang: LangId): Op => b => {
  const from = langOf(b)
  if (from === lang) return b
  const { lang: _old, ...rest } = b
  void _old
  return refitWords(b, {
    ...rest, ...(lang !== 'en' ? { lang } : {}),
    ...(b.cover ? { cover: rewriteLooks(b.cover, from, lang) } : {}), ...(b.backCover ? { backCover: rewriteStrip(rewriteLooks(b.backCover, from, lang), from, lang) } : {}),
    pages: b.pages.map((p) => rewritePage(p, from, lang)),
  })
}
