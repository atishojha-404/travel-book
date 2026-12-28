// Moving, copying and deleting pages from the view of all pages.
import { describe, expect, it } from 'vitest'
import { coverForBuild } from '../../src/core/coverPhotos'
import { addFriendNotes } from '../../src/core/friendNotes'
import { rotatedBounds } from '../../src/core/layout/diary'
import { isPanoramaHalf, startsPair } from '../../src/core/layout/panorama'
import { pageSide } from '../../src/core/layout/spreads'
import type { Book, Element, Page, PageKind } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { History, canDeletePage, deletePage, insertPageAfter, type Op } from '../../src/core/ops'
import { bodyOf, canCopy, dayOrder, deletable, deletePages, dropIndex, duplicatePages, earlierPlace, laterPlace, movePages, placeForNumber, whyStays, withPartners } from '../../src/core/pageOrder'
import { pagesForCopy } from '../../src/core/pdf/plan'
import { volumePages } from '../../src/core/pdf/volumes'
import { printCheck } from '../../src/core/printCheck'
import { fromJson, toJson } from '../../src/core/serialize'
import { safeBox } from '../../src/core/units'

type PhotoEl = Extract<Element, { type: 'photo' }>
const pg = (id: string, kind: PageKind = 'content', elements: Element[] = [], extra: Partial<Page> = {}): Page => ({ id, kind, background: 'lined', elements, ...extra })
const photo = (id: string, extra: Partial<PhotoEl> = {}): PhotoEl =>
  ({ id, type: 'photo', box: { x: 40, y: 40, w: 50, h: 50 }, rotation: 0, photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', ...extra })
const words = (id: string, extra: Partial<Extract<Element, { type: 'text' }>> = {}): Element =>
  ({ id, type: 'text', box: { x: 40, y: 100, w: 60, h: 10 }, rotation: 0, text: 'Hello', font: 'kalam', sizePt: 12, color: '#000000', align: 'left', ...extra })
const half = (id: string, pano: string, side: 'left' | 'right', b = newBook('', '')): PhotoEl =>
  photo(id, { panorama: { id: pano, half: side }, box: { x: side === 'left' ? -b.bleed : -b.trim.w - b.bleed, y: -b.bleed, w: 2 * b.trim.w + 2 * b.bleed, h: b.trim.h + 2 * b.bleed } })
const front = () => [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication')]
const book = (...pages: Page[]): Book => ({ ...newBook('T', 'A'), photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: null }], pages })
const ids = (b: Book) => b.pages.map((p) => p.id)
const body = (b: Book) => ids(b).slice(3, -1)
/** c1 c2 c3 c4, and the back: 8 pages. */
const plain = () => book(...front(), ...['c1', 'c2', 'c3', 'c4'].map((id, i) => pg(id, 'content', [photo(`e${id}`)], { day: Math.floor(i / 2) + 1 })), pg('back', 'back'))
/** c1, c2, the pair l r (pages 6 and 7 on one spread), c3, n, back. */
const paired = () => book(...front(), pg('c1', 'content', [photo('e1')]), pg('c2', 'content', [photo('e2')]), pg('l', 'content', [half('hl', 'P', 'left')]), pg('r', 'content', [half('hr', 'P', 'right')]),
  pg('c3', 'content', [photo('e3')]), pg('n1', 'notes'), pg('n2', 'notes'), pg('n3', 'notes'), pg('back', 'back'))

describe('movePages', () => {
  it('puts a page, or several in their order, before another', () => {
    expect(body(movePages(['c3'], 'c1')(plain()))).toEqual(['c3', 'c1', 'c2', 'c4'])
    expect(body(movePages(['c4', 'c1'], 'c3')(plain()))).toEqual(['c2', 'c1', 'c4', 'c3'])
    expect(body(movePages(['c1'], null)(plain()))).toEqual(['c2', 'c3', 'c4', 'c1'])
  })
  it('is the same book when nothing moves', () => {
    const b = plain()
    for (const op of [movePages(['c2'], 'c3'), movePages(['c2'], 'c2'), movePages(['c4'], null), movePages(['cover', 'crew', 'ded', 'back'], 'c3'), movePages(['nope'], 'c1'), movePages([], 'c1')]) expect(op(b)).toBe(b)
  })
  it('never lands before the dedication or after the back', () => {
    for (const before of ['cover', 'crew', 'ded']) expect(ids(movePages(['c3'], before)(plain()))).toEqual(['cover', 'crew', 'ded', 'c3', 'c1', 'c2', 'c4', 'back'])
    expect(ids(movePages(['c1'], 'back')(plain())).at(-1)).toBe('back')
  })
  it('the end is before the blank pages that pad the book', () => {
    expect(movePages(['c1'], null)(paired()).pages.filter((p) => p.elements.length).map((p) => p.id)).toEqual(['c2', 'l', 'r', 'c3', 'c1'])
    expect(movePages(['c1'], null)(paired()).pages.at(-2)).toMatchObject({ kind: 'notes', elements: [] })
  })
  it('keeps what is on a page where it was in the safe area, whichever side it comes on', () => {
    const b = plain(), out = movePages(['c1'], 'c3')(b)
    const inside = (x: Book, id: string) => { const i = ids(x).indexOf(id); return x.pages[i].elements[0].box.x - safeBox(x, pageSide(i)).x }
    for (const id of ['c1', 'c2', 'c3', 'c4']) expect(inside(out, id)).toBeCloseTo(inside(b, id), 9)
  })
  it('a photo from edge to edge that an earlier version slid off the page is put back when its page changes side', () => {
    const b = plain(), full = { x: -b.bleed, y: -b.bleed, w: b.trim.w + 2 * b.bleed, h: b.trim.h + 2 * b.bleed }, slid = b.gutterSafe - b.safe
    const set = (id: string, x: number): Book => ({ ...b, pages: b.pages.map((p) => (p.id === id ? { ...p, elements: [photo('f', { box: { ...full, x } })] } : p)) })
    const x = (o: Book, id: string) => (o.pages.find((p) => p.id === id)!.elements[0]).box.x
    for (const id of ['c1', 'c2']) {
      const right = pageSide(ids(b).indexOf(id)) === 'right', wrong = -b.bleed + (right ? slid : -slid)
      const other = movePages(['c1'], 'c3')(set(id, wrong))
      expect(x(other, id)).toBeCloseTo(-b.bleed, 9)
      // Anywhere else the person put it there.
      expect(x(movePages(['c1'], 'c3')(set(id, wrong + 1)), id)).toBe(wrong + 1)
    }
  })
  it('a photo from edge to edge stays so', () => {
    const b = plain(), full = { x: -b.bleed, y: -b.bleed, w: b.trim.w + 2 * b.bleed, h: b.trim.h + 2 * b.bleed }
    b.pages[3] = pg('c1', 'content', [photo('ec1', { box: full })])
    expect(movePages(['c1'], 'c3')(b).pages[4].elements[0].box).toEqual(full)
    expect(insertPageAfter(2)(b).pages[4].elements[0].box).toEqual(full)
  })
  it('a page of a day keeps its day', () => {
    expect(movePages(['c4'], 'c1')(plain()).pages[3].day).toBe(2)
  })
  it('a blank page the person moves is theirs, no longer a filler', () => {
    const b = plain()
    b.pages[5] = pg('c3', 'content', [], { filler: true })
    expect(movePages(['c3'], 'c1')(b).pages[3]).toEqual(pg('c3', 'content', []))
  })
})

describe('panoramas', () => {
  const whole = (b: Book) => { const i = ids(b).indexOf('l'); return startsPair(b.pages, i) && pageSide(i) === 'left' && b.pages[i + 1].id === 'r' }
  it('move as a pair, by either half, and stay on one spread', () => {
    for (const id of ['l', 'r']) for (const before of ['c1', 'c2', 'c3', null]) {
      const out = movePages([id], before)(paired())
      expect(whole(out)).toBe(true)
      expect(out.pages.length % 4).toBe(0)
    }
  })
  it('nothing lands between the halves: it goes after them', () => {
    const out = movePages(['c1'], 'r')(paired())
    expect(whole(out)).toBe(true)
    expect(ids(out).indexOf('c1')).toBe(ids(out).indexOf('r') + 1)
  })
  it('a filler comes when a pair would start on the right, and goes with the reason for it', () => {
    const b = paired(), out = movePages(['c1'], 'c3')(b) // l would start on page 5
    const at = ids(out).indexOf('l')
    expect(out.pages[at - 1]).toMatchObject({ kind: 'content', elements: [], filler: true })
    expect(whole(out)).toBe(true)
    expect(ids(movePages(['c1'], 'c2')(out)).slice(0, 8)).toEqual(ids(b).slice(0, 8))
    // The pair moves away: its filler doesn't stay behind.
    expect(movePages(['l'], 'c2')(out).pages.filter((p) => p.filler).length).toBeLessThanOrEqual(1)
  })
  it('a filler that is still needed is the same page', () => {
    const out = movePages(['c1'], 'c3')(paired()), filler = out.pages.find((p) => p.filler)!
    const later = movePages(['c1'], null)(out)
    expect(later.pages.find((p) => p.filler)?.id ?? filler.id).toBe(filler.id)
  })
  it('the blank page before a pair stays, and says why', () => {
    const out = movePages(['c1'], 'c3')(paired()), i = out.pages.findIndex((p) => p.filler)
    expect(whyStays(out, out.pages[i].id)).toMatch(/one spread/)
    expect(movePages([out.pages[i].id], 'c2')(out)).toBe(out)
    expect(withPartners(out, [out.pages[i].id, 'r'])).toEqual(['l', 'r'])
  })
})

describe('where a move can go', () => {
  it('earlier and later go past one page, or a whole panorama', () => {
    const b = paired()
    const go = (id: string, place: typeof earlierPlace) => { const at = place(b, [id]); return at === undefined ? undefined : body(movePages([id], at)(b)).filter((x) => /^(c\d|l|r)$/.test(x)).join(' ') }
    expect(go('c3', earlierPlace)).toBe('c1 c2 c3 l r')
    expect(go('c2', laterPlace)).toBe('c1 l r c2 c3')
    expect(go('r', earlierPlace)).toBe('c1 l r c2 c3')
    expect(go('l', laterPlace)).toBe('c1 c2 c3 l r')
    expect(go('c1', earlierPlace)).toBeUndefined()
    expect(go('c3', laterPlace)).toBeUndefined()
    expect(earlierPlace(b, ['cover'])).toBeUndefined()
  })
  it('a blank page of the padding can be brought in', () => {
    const b = paired(), out = movePages(['n2'], earlierPlace(b, ['n2'])!)(b)
    expect(ids(out).indexOf('n2')).toBeLessThan(ids(out).indexOf('c3'))
    expect(laterPlace(b, ['n1'])).toBeUndefined()
  })
  it('a number is where the first page comes to stand, or as near as may be', () => {
    const b = plain()
    expect(ids(movePages(['c4'], placeForNumber(b, ['c4'], 5)!)(b))[4]).toBe('c4')
    expect(ids(movePages(['c1'], placeForNumber(b, ['c1'], 7)!)(b))[6]).toBe('c1')
    expect(ids(movePages(['c2'], placeForNumber(b, ['c2'], 1)!)(b))[3]).toBe('c2')
    expect(ids(movePages(['c2'], placeForNumber(b, ['c2'], 99)!)(b))[6]).toBe('c2')
  })
  it('a drop on the cover, the padding or a panorama is taken to the nearest place there is', () => {
    const b = paired()
    expect([0, 2, 3, 4, 5, 6, 7, 8, 9, 12].map((at) => dropIndex(b, at))).toEqual([3, 3, 3, 4, 5, 7, 7, 8, 8, 8])
    const out = movePages(['c1'], 'c3')(b), l = ids(out).indexOf('l')
    expect(out.pages[l - 1].filler).toBe(true)
    expect(dropIndex(out, l)).toBe(l - 1)
  })
  it('the body is between the dedication and the padding', () => {
    expect(bodyOf(paired().pages)).toEqual({ start: 3, end: 8 })
    expect(bodyOf(plain().pages)).toEqual({ start: 3, end: 7 })
  })
})

describe('duplicatePages', () => {
  const rich = (): Book => {
    const b = book(...front(), pg('w', 'content', [words('q', { role: 'prompt', block: 'B' }), words('a', { role: 'prompt-answer', block: 'B' }), words('n', { role: 'friend-note', noteBy: 'm1', said: { key: 'newText' } })], { day: 2 }),
      pg('l', 'content', [half('hl', 'P', 'left')]), pg('r', 'content', [half('hr', 'P', 'right')]), pg('x', 'content', [photo('ex')]), pg('back', 'back'))
    // l on page 5 would be on the right: one page more in front.
    b.pages.splice(3, 0, pg('c0', 'content', [photo('e0')]))
    return b
  }
  it('gives everything new ids, joined as the originals are', () => {
    const b = rich(), out = duplicatePages(['w', 'l'])(b)
    const all = out.pages.flatMap((p) => p.elements.map((e) => e.id))
    expect(new Set(all).size).toBe(all.length)
    expect(new Set(ids(out)).size).toBe(out.pages.length)
    const at = ids(out).indexOf('r') + 1, w2 = out.pages.slice(at).find((p) => p.day === 2)!
    const [q, a, n] = w2.elements as Extract<Element, { type: 'text' }>[]
    expect(q.block).toBe(a.block)
    expect(q.block).not.toBe('B')
    expect(n).toMatchObject({ noteBy: 'm1', said: { key: 'newText' }, text: 'Hello' })
    const panos = out.pages.flatMap((p) => p.elements.filter((e): e is PhotoEl => e.type === 'photo' && isPanoramaHalf(e)))
    expect(panos.length).toBe(4)
    expect(new Set(panos.map((e) => e.panorama!.id)).size).toBe(2)
    out.pages.forEach((p, i) => { if (p.elements.some((e) => e.type === 'photo' && e.panorama?.half === 'left')) { expect(pageSide(i)).toBe('left'); expect(startsPair(out.pages, i)).toBe(true) } })
  })
  it('a copy looks the same on the other side', () => {
    const b = plain(), out = duplicatePages(['c1'])(b), s = (i: number) => out.pages[i].elements[0].box.x - safeBox(out, pageSide(i)).x
    expect(out.pages[4]).toMatchObject({ day: 1, elements: [{ photoId: 'a.jpg' }] })
    expect(s(4)).toBeCloseTo(s(3), 9)
  })
  it('not the fixed pages, nor the padding', () => {
    const b = paired()
    for (const id of ['cover', 'crew', 'ded', 'back', 'n1']) { expect(canCopy(b, id)).toBe(false); expect(duplicatePages([id])(b)).toBe(b) }
    expect(canCopy(b, 'r')).toBe(true)
  })
  it("a friend's notes sent again replace those on the copy too", () => {
    const b: Book = { ...book(...front(), pg('d1', 'content', [photo('e')], { day: 1 }), pg('d2', 'content', [photo('f')], { day: 1 }), pg('d3', 'content', [photo('g')], { day: 1 }), pg('d4', 'content', [photo('h')], { day: 1 }), pg('back', 'back')), dateRange: ['2024-11-05', '2024-11-05'], crew: [{ id: 'm1', name: 'Priya' }],
      photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: '2024-11-05T10:00:00' }], picks: ['a.jpg'] }
    const file = (note: string) => ({ memberId: 'm1', memberName: 'Priya', notes: { '2024-11-05': note }, other: '' }) as unknown as Parameters<typeof addFriendNotes>[0]
    const noted = addFriendNotes(file('First'), [])(b)
    const page = noted.pages.find((p) => p.elements.some((e) => e.type === 'text' && e.noteBy === 'm1'))!
    const again = addFriendNotes(file('Second'), [])(duplicatePages([page.id])(noted))
    const notes = again.pages.flatMap((p) => p.elements.flatMap((e) => (e.type === 'text' && e.noteBy === 'm1' ? [e.text] : [])))
    expect(notes).toEqual(['Second\n— Priya'])
  })
})

describe('deletePages', () => {
  it('follows the rules of deleting one', () => {
    const b = paired()
    for (const p of b.pages) {
      if (isPanoramaHalf(p.elements[0] ?? words('x'))) continue
      const one = deletePage(p.id)(b), many = deletePages([p.id])(b)
      expect(many === b).toBe(!canDeletePage(b, p.id))
      expect(many.pages.map((x) => x.elements)).toEqual(one.pages.map((x) => x.elements))
    }
  })
  it('takes several at once, a pair with its filler', () => {
    const b = movePages(['c1'], 'c3')(paired())
    const out = deletePages(['l', 'r', 'cover'])(b)
    expect(out.pages.filter((p) => p.kind === 'content').map((p) => p.id)).toEqual(['c2', 'c1', 'c3'])
    expect(out.pages.length % 4).toBe(0)
  })
})

describe('a blank page the person made before a panorama', () => {
  const blank = () => { const b = paired(); b.pages[4] = pg('c2'); return b }
  it('goes with the panorama', () => {
    expect(deletable(blank(), ['c2', 'l', 'r'])).toEqual(['c2', 'l', 'r'])
    expect(body(deletePages(['c2', 'l', 'r'])(blank())).slice(0, 2)).toEqual(['c1', 'c3'])
  })
  it('goes by itself: a blank page of the app is there instead, and goes when nothing needs it', () => {
    const out = deletePages(['c2'])(blank())
    expect(ids(out)).not.toContain('c2')
    expect(out.pages[4]).toMatchObject({ filler: true, elements: [] })
    expect(whyStays(out, out.pages[4].id)).toMatch(/one spread/)
    expect(deletePages(['l', 'r'])(out).pages.some((p) => p.filler)).toBe(false)
  })
})

describe('changing side', () => {
  const REACH = 0.5 // the print check's
  const covers = (b: Book, e: Element, edge: number) => {
    const t = (e.rotation * Math.PI) / 180, { x, y, w, h } = e.box, cx = x + w / 2, cy = y + h / 2
    return [[-edge, -edge], [b.trim.w + edge, -edge], [-edge, b.trim.h + edge], [b.trim.w + edge, b.trim.h + edge]].every(([px, py]) => {
      const dx = px - cx, dy = py - cy
      return Math.abs(dx * Math.cos(t) + dy * Math.sin(t)) <= w / 2 + REACH && Math.abs(dy * Math.cos(t) - dx * Math.sin(t)) <= h / 2 + REACH
    })
  }
  const there = movePages(['c1'], 'c3'), again = movePages(['c1'], 'c2')
  const on = (b: Book, e: Element) => { const x = { ...b, pages: b.pages.slice() }; x.pages[3] = pg('c1', 'content', [e, words('w')]); return x }
  const now = (b: Book) => b.pages.find((p) => p.id === 'c1')!.elements
  const sizes: Book[] = [plain(), { ...plain(), trim: { preset: 'A4-landscape', w: 297, h: 210 } }, { ...plain(), trim: { preset: 'A4', w: 210, h: 297 }, bleed: 0 }]

  it('and back again gives the very same page, whatever is on it', () => {
    const r = random(5), f = () => (r(100000) - 30000) / 317
    let covering = 0
    for (let k = 0; k < 3000; k++) {
      const base = sizes[r(3)], W = base.trim.w, H = base.trim.h, B = base.bleed, near = () => (r(5) - 2) * 0.3
      const rotation = [0, 0, 90, 270, 180, r(360), r(10) - 5][r(7)]
      const turned = rotation % 180 === 90, w = turned ? H : W, h = turned ? W : H, grow = r(3) ? 0 : r(120)
      const box = r(4) ? { w: w + 2 * B + grow, h: h + 2 * B + grow, x: (W - w) / 2 - B - grow / 2 + near(), y: (H - h) / 2 - B - grow / 2 + near() } : { x: f(), y: f(), w: 20 + r(500), h: 20 + r(500) }
      const b = on(base, photo('big', { box, rotation })), over = there(b), home = again(over)
      expect(ids(home)).toEqual(ids(b))
      expect(now(home)).toEqual(now(b))
      const e = now(b)[0], e2 = now(over)[0]
      for (const edge of [0, B]) if (covers(b, e, edge)) { covering++; expect(covers(over, e2, edge)).toBe(true) }
      // What is narrower than the page keeps its place in the safe area.
      if (rotatedBounds(e.box, e.rotation).w < W - 2 * REACH) expect(Math.abs(e2.box.x - e.box.x)).toBeCloseTo(b.gutterSafe - b.safe, 6)
    }
    expect(covering).toBeGreaterThan(1000)
  })
  it('a photo that hangs over the page stays put both ways', () => {
    const b = on(plain(), photo('big', { box: { x: 3, y: 0, w: 260, h: 260 } }))
    expect(now(there(b))[0].box.x).toBe(3)
    expect(now(again(there(b)))[0].box.x).toBe(3)
  })
  it('a full-page photo turned a quarter on a wide page stays put', () => {
    const b = on(sizes[1], photo('big', { rotation: 90, box: { x: 43.5 - 3, y: -43.5 - 3, w: 216, h: 303 } }))
    expect(now(there(b))[0].box).toEqual(now(b)[0].box)
  })
})

describe('dayOrder', () => {
  const heading = (day: number) => words(`h${day}`, { role: 'day-heading', text: `Day ${day}` })
  const trip = () => book(...front(), pg('o', 'content', [words('t', { role: 'chapter-title' })], { day: 1 }), pg('a', 'content', [heading(1)], { day: 1 }), pg('b', 'content', [], { day: 1 }), pg('c', 'content', [heading(2)], { day: 2 }), pg('s'), pg('d', 'content', [heading(3)], { day: 3 }), pg('n', 'notes'), pg('back', 'back'))
  it('says nothing while the days follow each other', () => expect(dayOrder(trip().pages)).toBeNull())
  it('names the first day out of order', () => {
    expect(dayOrder(movePages(['c'], 'b')(trip()).pages)).toMatch(/Day 1 comes after Day 2/)
  })
  it('names a day whose heading no longer comes first', () => {
    expect(dayOrder(movePages(['b'], 'a')(trip()).pages)).toMatch(/Day 1 no longer starts with its heading/)
  })
})

it('a rebuild still knows the cover photo of an old book after its days were put in another order', () => {
  const b: Book = { ...book(pg('cover', 'cover', [photo('h', { role: 'cover-hero' })]), pg('crew', 'crew'), pg('ded', 'dedication'), pg('d1', 'content', [photo('x')], { day: 1 }), pg('d2', 'content', [photo('y', { photoId: 'b.jpg' })], { day: 2 }), pg('back', 'back')),
    photos: ['a.jpg', 'b.jpg', 'c.jpg'].map((id) => ({ id, relPath: id, size: 1, takenAt: null })), picks: ['a.jpg', 'b.jpg', 'c.jpg'] }
  expect(coverForBuild(b, [], 'c.jpg').choice.photoIds).toBeUndefined()
  expect(coverForBuild(movePages(['d2'], 'd1')(b), [], 'c.jpg').choice.photoIds).toBeUndefined()
})

// ---- Many random moves ------------------------------------------------------------------------------

function random(seed: number) { let s = seed; return (n: number) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n) } }

function randomBook(r: (n: number) => number): Book {
  const pages = front()
  let n = 0
  const count = 4 + r(20)
  while (pages.length < count + 3) {
    n++
    const what = r(6), day = 1 + Math.floor(n / 3)
    if (what === 0) {
      if (pageSide(pages.length) === 'right') pages.push(pg(`f${n}`, 'content', [], { filler: true }))
      pages.push(pg(`l${n}`, 'content', [half(`hl${n}`, `P${n}`, 'left'), words(`wl${n}`)], { day }), pg(`r${n}`, 'content', [half(`hr${n}`, `P${n}`, 'right')], { day }))
    } else if (what === 1) pages.push(pg(`b${n}`))
    else if (what === 2) pages.push(pg(`n${n}`, 'notes', r(2) ? [words(`wn${n}`)] : []))
    else pages.push(pg(`c${n}`, 'content', [photo(`e${n}`, { box: { x: safeBox(newBook('', ''), pageSide(pages.length)).x + r(40), y: 20 + r(40), w: 60, h: 60 } }), words(`t${n}`, { block: `B${n}`, role: 'prompt' })], { day }))
  }
  if (!pages.at(-1)!.elements.length) pages.push(pg('last', 'content', [photo('elast')]))
  let k = 0
  while ((pages.length + 1) % 4) pages.push(pg(`pad${k++}`, 'notes'))
  pages.push(pg('back', 'back'))
  return book(...pages)
}

const elements = (b: Book) => b.pages.flatMap((p) => p.elements.map((e) => e.id))
const pairsOf = (b: Book) => b.pages.flatMap((p, i) => (startsPair(b.pages, i) ? [p.id] : []))
/** Where every element is in its page's safe area; halves of a panorama have their own place. */
const places = (b: Book) => new Map(b.pages.flatMap((p, i) => p.elements.map((e) => [e.id, isPanoramaHalf(e) ? e.box.x : Math.round((e.box.x - safeBox(b, pageSide(i)).x) * 1e6) / 1e6] as const)))
const warnings = (b: Book) => printCheck(b, [], { copies: false }).filter((i) => i.check !== 'empty').map((i) => `${i.check} ${i.elId}`).sort()

function sound(b: Book) {
  expect(b.pages.length % 4).toBe(0)
  expect(ids(b).slice(0, 3)).toEqual(['cover', 'crew', 'ded'])
  expect(ids(b).at(-1)).toBe('back')
  expect(new Set(ids(b)).size).toBe(b.pages.length)
  const els = elements(b)
  expect(new Set(els).size).toBe(els.length)
  const halves = b.pages.flatMap((p, i) => (p.elements.some(isPanoramaHalf) ? [i] : []))
  const pairs = b.pages.flatMap((_, i) => (startsPair(b.pages, i) ? [i] : []))
  expect(halves).toEqual(pairs.flatMap((i) => [i, i + 1]))
  for (const i of pairs) expect(pageSide(i)).toBe('left')
}

describe('over many random edits', () => {
  it('nothing is lost or doubled, pairs stay whole, and undo gives back the very same books', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const r = random(seed), first = randomBook(r)
      sound(first)
      const h = new History(first), seen: Book[] = [first]
      for (let step = 0; step < 12; step++) {
        const b = h.current, pick = () => b.pages[r(b.pages.length)].id
        const some = Array.from({ length: 1 + r(4) }, pick), before = r(6) ? pick() : null
        const moving = r(5) > 1
        const op: Op = moving ? movePages(some, before) : r(2) ? duplicatePages(some) : deletePages(withPartners(b, some))
        h.apply(op)
        const out = h.current
        if (out === b) continue
        seen.push(out)
        sound(out)
        if (moving) {
          expect(elements(out).sort()).toEqual(elements(b).sort())
          expect(places(out)).toEqual(new Map(elements(out).map((id) => [id, places(b).get(id)])))
          expect(pairsOf(out).sort()).toEqual(pairsOf(b).sort())
          expect(warnings(out)).toEqual(warnings(b))
          // A page the person left blank is theirs to keep; only fillers and the padding come and go.
          for (const p of b.pages) if (p.elements.length || (p.kind === 'content' && !p.filler)) expect(ids(out)).toContain(p.id)
          // Those not moved keep their order.
          const moved = new Set(withPartners(b, some)), rest = (x: Book) => x.pages.filter((p) => p.elements.length && !moved.has(p.id)).map((p) => p.id)
          expect(rest(out)).toEqual(rest(b))
        }
      }
      while (seen.length > 1) { expect(h.current).toBe(seen.pop()); expect(h.undo()).toBe(true) }
      expect(h.current).toBe(first)
      expect(h.canUndo).toBe(false)
    }
  }, 60_000)

  it('what is made of the book follows: saving, a friend’s copy, volumes', () => {
    for (let seed = 200; seed < 230; seed++) {
      const r = random(seed)
      let b: Book = { ...randomBook(r), crew: [{ id: 'm1', name: 'Priya' }] }
      for (let k = 0; k < 6; k++) b = movePages([b.pages[r(b.pages.length)].id, b.pages[r(b.pages.length)].id], b.pages[r(b.pages.length)].id)(b)
      expect(fromJson(toJson(b)).pages.map((p) => p.id)).toEqual(ids(b))
      const copy = pagesForCopy(b, b.crew[0])
      expect(copy.map((p) => p.id).slice(3)).toEqual(ids(b).slice(3))
      const volumes = volumePages(b, copy, 2)
      const inside = volumes.flat().filter((p) => p.kind === 'content').map((p) => p.id)
      expect(inside).toEqual(b.pages.filter((p) => p.kind === 'content').map((p) => p.id))
      for (const v of volumes) { expect(v.length % 4).toBe(0); v.forEach((_, i) => { if (startsPair(v, i)) expect(pageSide(i)).toBe('left') }) }
    }
  })
})
