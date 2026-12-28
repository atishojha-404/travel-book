// A cut thing put back after the book has changed: whose it is then, and what it says.
import { describe, expect, it } from 'vitest'
import { moveElements, orderElements, removeElements } from '../../src/core/arrange'
import { copyElements, pasted, pasteElements } from '../../src/core/clipboard'
import { applyCrew, setBookInfo } from '../../src/core/crew'
import { addFriendNotes } from '../../src/core/friendNotes'
import { setLanguage } from '../../src/core/language'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { setBackPart } from '../../src/core/layout/backCover'
import { setCoverDesign, setCoverPhoto } from '../../src/core/look'
import { addElement } from '../../src/core/ops'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'

const items: MediaItem[] = Array.from({ length: 8 }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 4)}T1${i}:00:00`, camera: 'cam', orientation: 1, width: 4000, height: 3000,
}))
const crew = [{ id: '1', name: 'Asha' }, { id: '2', name: 'Ben' }]
const built = (): Book => autoLayout({ ...newBook('Goa', 'Atish'), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: items.map((i) => i.id), crew }, items)
const on = (b: Book, fn: (p: Page) => boolean) => b.pages.find(fn)!
const kind = (k: string) => (p: Page) => p.kind === k
const role = (r: string, text?: string) => (e: Element) => 'role' in e && e.role === r && (text === undefined || (e.type === 'text' && e.text === text))
/** Cuts the first such thing, changes the book, and pastes it on its page or on `to`. */
function cutAnd(b: Book, page: (p: Page) => boolean, el: (e: Element) => boolean, change: (b: Book) => Book, to = page): { b: Book; e: Element; was: Element } {
  const p = on(b, page), was = p.elements.find(el)!, clip = copyElements(b, p.id, [was.id], true)!
  const now = change(removeElements(p.id, [was.id])(b)), at = on(now, to).id, made = pasted(now, clip, at)
  if (typeof made === 'string') throw new Error(made)
  return { b: pasteElements(at, made)(now), e: made[0], was }
}
const same = (b: Book) => b

describe('a cut thing has its role back', () => {
  it('when nothing took its place, also beside others of its kind', () => {
    const b = built(), collage = setCoverDesign('collage', { items })(b)
    for (const [book, page, el] of [[b, kind('crew'), role('crew-name', 'Asha')], [b, kind('cover'), role('title')], [b, (p) => p.day === 1, role('day-heading')], [collage, kind('cover'), role('cover-extra')], [b, kind('back'), role('back-line')]] as [Book, (p: Page) => boolean, (e: Element) => boolean][]) {
      const { e, was } = cutAnd(book, page, el, same)
      expect(e).toEqual(was)
    }
  })
  it('but not when the app has made another since, whatever that says or shows', () => {
    const b = setCoverDesign('kraft', { items })(built())
    expect(cutAnd(b, kind('cover'), role('cover-hero'), setCoverPhoto('p5')).e).not.toHaveProperty('role')
    expect(cutAnd(b, kind('crew'), role('crew-name', 'Asha'), applyCrew([{ id: '1', name: 'Zoe' }, crew[1]])).e).not.toHaveProperty('role')
    const ticked = (x: Book) => setBackPart('made', true, items)(x)
    expect(cutAnd(b, kind('back'), (e) => e.type === 'text' && e.said?.key === 'madeWith', ticked).e).not.toHaveProperty('role')
    // Another line of the back is another thing.
    expect(cutAnd(b, kind('back'), (e) => e.type === 'text' && e.said?.key === 'madeWith', (x) => setBackPart('facts', true, items)(setBackPart('facts', false, items)(x))).e).toHaveProperty('role', 'back-line')
  })
  it('for a day over all of its pages', () => {
    const b = built(), first = on(b, (p) => p.day === 1), i = b.pages.indexOf(first), two = { ...b, pages: [...b.pages.slice(0, i + 1), { ...first, id: 'second', elements: [] }, ...b.pages.slice(i + 1)] }
    const anew = (x: Book): Book => ({ ...x, pages: x.pages.map((p) => (p.id === first.id ? { ...p, elements: [...p.elements, { ...first.elements.find(role('day-heading'))!, id: 'new' }] } : p)) })
    expect(cutAnd(two, (p) => p.id === first.id, role('day-heading'), anew, (p) => p.id === 'second').e).not.toHaveProperty('role')
    expect(cutAnd(two, (p) => p.id === first.id, role('day-heading'), same, (p) => p.id === 'second').e).toHaveProperty('role')
  })
  it('for a friend\'s note over the whole book', () => {
    const file = (text: string) => ({ format: 'travel-book-notes', version: 1, bookTitle: 'Goa', memberId: '1', memberName: 'Asha', notes: { '2024-11-05': text } }) as unknown as Parameters<typeof addFriendNotes>[0]
    const b = addFriendNotes(file('Sun'), items)(built()), noted = (p: Page) => p.elements.some(role('friend-note'))
    expect(cutAnd(b, noted, role('friend-note'), same, (p) => p.elements.some(role('friends-heading'))).e).toHaveProperty('noteBy', '1')
    const { e } = cutAnd(b, noted, role('friend-note'), addFriendNotes(file('Rain'), items), noted)
    expect(e).not.toHaveProperty('noteBy'); expect(e).not.toHaveProperty('role')
  })
  it('the crew stamp too: there is never a second of the app\'s', () => {
    const { b, e } = cutAnd(built(), kind('crew'), (x) => x.type === 'stamp', applyCrew([crew[0]]))
    expect(on(applyCrew([crew[1]])(b), kind('crew')).elements.filter((x) => x.type === 'stamp').map((x) => x.id)).toContain(e.id)
  })
})

describe('the crew stamp', () => {
  const m = (id: string, name: string) => ({ id, name })
  const page = (b: Book, k: string) => on(b, kind(k))
  const stamp = (b: Book) => page(b, 'crew').elements.filter((e) => e.type === 'stamp')
  it('and its copy are told apart whatever their order', () => {
    const b0 = built(), id = page(b0, 'crew').id, own = stamp(b0)[0]
    const made = pasted(b0, copyElements(b0, id, [own.id])!, id) as Element[]
    const b1 = pasteElements(id, made)(b0)
    for (const b of [b1, orderElements(id, [own.id], 'front')(b1), orderElements(id, [made[0].id], 'back')(moveElements(id, [own.id], 9, 9)(b1))]) {
      const after = stamp(applyCrew([m('1', 'Zoe')])(b)).map((e) => e.id)
      expect(after).toHaveLength(2); expect(after).toContain(made[0].id); expect(after).not.toContain(own.id)
    }
  })
})

describe('what it says then', () => {
  it('a title has the book\'s name of now, one the person worded otherwise only when that has changed', () => {
    const { b, e } = cutAnd(built(), kind('cover'), role('title'), setBookInfo({ title: 'Kerala' }))
    expect(e).toMatchObject({ role: 'title', text: 'Kerala' }); expect(b.title).toBe('Kerala')
  })
  it('the app\'s words are in the language of now, and follow it from then on', () => {
    const day = (p: Page) => p.day === 1
    const { b, e } = cutAnd(built(), day, role('day-heading'), setLanguage('de'))
    expect(e).toMatchObject({ text: 'Tag 1', role: 'day-heading' })
    expect(on(setLanguage('fr')(b), day).elements.find((x) => x.id === e.id)).toMatchObject({ text: 'Jour 1' })
  })
  it('a copy\'s too, and the person\'s own words stay', () => {
    const b = built(), back = on(b, kind('back')), made = back.elements.find((e) => e.type === 'text' && e.said?.key === 'madeWith')!
    const out = pasted(setLanguage('de')(b), copyElements(b, back.id, [made.id])!, back.id) as Element[]
    expect(out[0]).toMatchObject({ text: 'Erstellt mit Travel Book', said: { key: 'madeWith' } })
    const worded: Book = { ...b, pages: b.pages.map((p) => (p === back ? { ...p, elements: [{ ...made, text: 'By us' } as Element] } : p)) }
    expect((pasted(setLanguage('de')(worded), copyElements(worded, back.id, [made.id])!, back.id) as Element[])[0]).toMatchObject({ text: 'By us' })
  })
})

describe('the tape of the cover photo', () => {
  const kraft = () => setCoverDesign('kraft', { items })(built())
  const cover = (b: Book) => on(b, kind('cover'))
  const tapes = (b: Book) => cover(b).elements.filter((e) => e.type === 'tape')
  it('goes and moves with it, whatever lies between them', () => {
    const b0 = kraft(), tape = tapes(b0)[0], hero = cover(b0).elements.find(role('cover-hero'))!
    expect(tape).toBeDefined()
    const st: Element = { id: 's', type: 'sticker', stickerId: 'tw:1f3d4', rotation: 0, box: { ...hero.box, h: 20 } }
    const between: Book = { ...b0, pages: b0.pages.map((p) => (p === cover(b0) ? { ...p, elements: p.elements.flatMap((e) => (e === hero ? [e, st] : [e])) } : p)) }
    const inFront = orderElements(cover(b0).id, [tape.id], 'front')(b0)
    for (const b of [between, inFront]) {
      expect(tapes(setCoverDesign('split', { items })(b))).toHaveLength(0)
      const moved = tapes(setCoverDesign('cloth', { items })(b)), plain = tapes(setCoverDesign('cloth', { items })(b0))
      expect(moved.map((e) => e.box)).toEqual(plain.map((e) => e.box)); expect(moved).toHaveLength(1)
    }
  })
  it('is not one the person put there instead', () => {
    const b0 = kraft(), tape = tapes(b0)[0], id = cover(b0).id, x = tape.box.x + tape.box.w / 2 - 18, y = tape.box.y + tape.box.h / 2 - 3.5
    const own = { ...tape, id: 'own', rotation: -6, box: { x, y, w: 36, h: 7 } } as Element
    const b = addElement(id, own)(removeElements(id, [tape.id])(b0))
    for (const design of ['split', 'photo', 'cloth', 'illustrated'] as const) expect(tapes(setCoverDesign(design, { items })(b)).find((e) => e.id === 'own')?.box, design).toEqual(own.box)
  })
})
