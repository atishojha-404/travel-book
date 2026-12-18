// Bringing a friend's notes into the book: where the pages go, re-import, panoramas, padding, and the messages.
import { describe, expect, test } from 'vitest'
import { addFriendNotes, friendNotesProblem, friendNotesSummary } from '../../src/core/friendNotes'
import type { NotesFile } from '../../src/core/friendNotes'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { pageSide } from '../../src/core/layout/spreads'
import { updateElement } from '../../src/core/ops'
import { safeBox } from '../../src/core/units'

const photo = (id: string, photoId: string, panorama?: { id: string; half: 'left' | 'right' }): Element =>
  ({ id, type: 'photo', photoId, box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', ...(panorama ? { panorama } : {}) }) as Element
const pg = (id: string, kind: Page['kind'], day?: number, elements: Element[] = []): Page =>
  ({ id, kind, background: kind === 'notes' ? 'lined' : 'plain', elements, ...(day !== undefined ? { day } : {}) })
const DATES = ['2024-11-03', '2024-11-04', '2024-11-05']

/** cover, crew, dedication, then days 1-3 (one photo page each), blank notes pages, back: 12 pages. */
function book(over: Partial<Book> = {}, pages?: Page[]): Book {
  return {
    ...newBook('Nepal', 'Atish'), crew: [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Ben' }],
    photos: DATES.map((d, i) => ({ id: `p${i + 1}`, relPath: `p${i + 1}.jpg`, size: 1, takenAt: `${d}T10:00:00` })), picks: ['p1', 'p2', 'p3'],
    pages: pages ?? [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'),
      pg('d1', 'content', 1, [photo('e1', 'p1')]), pg('d2', 'content', 2, [photo('e2', 'p2')]), pg('d3', 'content', 3, [photo('e3', 'p3')]),
      pg('n1', 'notes'), pg('n2', 'notes'), pg('n3', 'notes'), pg('n4', 'notes'), pg('n5', 'notes'), pg('back', 'back')],
    ...over,
  }
}
const file = (over: Partial<NotesFile> = {}): NotesFile => ({
  memberId: 'a', memberName: 'Asha', title: 'Nepal', days: DATES.map((date, i) => ({ date, label: `Day ${i + 1}` })), notes: {}, other: '', ...over,
})
const apply = (b: Book, f: NotesFile) => addFriendNotes(f, [])(b)
const texts = (p: Page) => p.elements.flatMap((e) => (e.type === 'text' ? [e] : []))
const friendsPages = (b: Book) => b.pages.filter((p) => texts(p).some((t) => t.role === 'friends-heading'))
const heading = (p: Page) => texts(p).find((t) => t.role === 'friends-heading')!.text
const notesOf = (p: Page) => texts(p).filter((t) => t.role === 'friend-note')

describe('addFriendNotes', () => {
  test('a note for days 1 and 3 puts a friends\' notes page right after each day\'s last page', () => {
    const b = apply(book(), file({ notes: { '2024-11-03': 'Great start', '2024-11-05': 'Last day' } }))
    const ids = b.pages.map((p) => p.id)
    const fp = friendsPages(b)
    expect(fp.map(heading)).toEqual(['Notes from friends · Day 1', 'Notes from friends · Day 3'])
    expect(b.pages[ids.indexOf('d1') + 1]).toBe(fp[0])
    expect(b.pages[ids.indexOf('d3') + 1]).toBe(fp[1])
    expect(fp[0]).toMatchObject({ kind: 'content', day: 1, background: 'lined' })
    expect(notesOf(fp[0]).map((t) => [t.text, t.noteBy, t.role])).toEqual([['Great start\n— Asha', 'a', 'friend-note']])
    expect(b.pages.length % 4).toBe(0)
    expect(b.pages[0].id).toBe('cover')
    expect(b.pages[b.pages.length - 1].kind).toBe('back')
  })

  test('notes shrink from 14 pt toward 10 pt and are 4 mm apart; crew order for a second friend', () => {
    let b = apply(book(), file({ notes: { '2024-11-04': 'One' } }))
    const first = notesOf(friendsPages(b)[0])[0]
    expect(first.sizePt).toBe(14)
    b = apply(b, file({ memberId: 'b', memberName: 'Ben', notes: { '2024-11-04': 'Two' } }))
    expect(friendsPages(b)).toHaveLength(1)
    const ns = notesOf(friendsPages(b)[0])
    expect(ns.map((t) => t.noteBy)).toEqual(['a', 'b'])
    expect(ns[1].box.y).toBeCloseTo(ns[0].box.y + ns[0].box.h + 4)
  })

  test('re-importing a friend replaces their notes, keeps an edited note and the other friend\'s, no re-stacking', () => {
    let b = apply(book(), file({ notes: { '2024-11-03': 'A1', '2024-11-04': 'A2' } }))
    b = apply(b, file({ memberId: 'b', memberName: 'Ben', notes: { '2024-11-03': 'B1' } }))
    const day1 = friendsPages(b)[0]
    const [a1, b1] = notesOf(day1)
    b = updateElement(day1.id, a1.id, { text: 'Owner edited' })(b)
    const before = notesOf(friendsPages(b)[0]).find((t) => t.noteBy === 'b')!
    b = apply(b, file({ notes: { '2024-11-03': 'A1 new', '2024-11-04': 'A2 new' } }))
    const fp = friendsPages(b)
    expect(fp).toHaveLength(2)
    const t1 = notesOf(fp[0])
    expect(t1.map((t) => t.text)).toEqual(['Owner edited', 'B1\n— Ben', 'A1 new\n— Asha'])
    expect(t1[0].noteBy).toBeUndefined()
    expect(t1[1]).toEqual(before) // untouched: same place and size
    expect(b1.id).toBe(t1[1].id)
    expect(notesOf(fp[1]).map((t) => t.text)).toEqual(['A2 new\n— Asha'])
  })

  test('a page left with only its heading is removed; one holding a sticker is kept', () => {
    let b = apply(book(), file({ notes: { '2024-11-03': 'A1', '2024-11-04': 'A2' } }))
    expect(friendsPages(b)).toHaveLength(2)
    const d2 = friendsPages(b)[1]
    const sticker: Element = { id: 'st', type: 'sticker', box: { x: 5, y: 5, w: 10, h: 10 }, rotation: 0, stickerId: 'tw:1f3d4' }
    b = { ...b, pages: b.pages.map((p) => (p.id === d2.id ? { ...p, elements: [...p.elements, sticker] } : p)) }
    const withoutNotes = apply(b, file({ notes: { '2024-11-05': 'A3' } }))
    expect(friendsPages(withoutNotes).map(heading)).toEqual(['Notes from friends · Day 2', 'Notes from friends · Day 3'])
    expect(withoutNotes.pages.some((p) => p.id === d2.id)).toBe(true)
    expect(withoutNotes.pages.length % 4).toBe(0)
    expect(withoutNotes.pages.filter((p) => p.elements.some((e) => e.id === 'st'))).toHaveLength(1)
    // same result as deleting the emptied page by hand through the delete path
    const bare = apply(book(), file({ notes: { '2024-11-03': 'A1' } }))
    const moved = apply(bare, file({ notes: { '2024-11-05': 'A3' } }))
    expect(friendsPages(moved).map(heading)).toEqual(['Notes from friends · Day 3'])
    expect(moved.pages.length).toBe(bare.pages.length)
  })

  test('a day ending in a panorama pair gets its page after the pair', () => {
    const pages = [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'),
      pg('d1', 'content', 1, [photo('e1', 'p1', { id: 'x', half: 'left' })]), pg('d1b', 'content', 1, [photo('e1b', 'p1', { id: 'x', half: 'right' })]),
      pg('d2', 'content', 2, [photo('e2', 'p2')]), pg('n1', 'notes'), pg('n2', 'notes'), pg('n3', 'notes'), pg('back', 'back')]
    const b = apply(book({}, pages), file({ notes: { '2024-11-03': 'Pano day' } }))
    const ids = b.pages.map((p) => p.id)
    const fp = friendsPages(b)[0]
    expect(ids.indexOf(fp.id)).toBe(ids.indexOf('d1b') + 1)
    expect(ids.indexOf('d1b')).toBe(ids.indexOf('d1') + 1)
  })

  test('the Anything else page lands before trailing blank notes pages and the book stays a multiple of 4', () => {
    const b = apply(book(), file({ other: 'Thanks all' }))
    const fp = friendsPages(b)
    expect(fp).toHaveLength(1)
    expect(heading(fp[0])).toBe('Notes from friends')
    expect(fp[0].day).toBeUndefined()
    expect(notesOf(fp[0]).map((t) => t.text)).toEqual(['Thanks all\n— Asha'])
    const i = b.pages.indexOf(fp[0])
    expect(b.pages[i - 1].id).toBe('d3')
    expect(b.pages.slice(i + 1).every((p) => p.kind === 'notes' || p.kind === 'back')).toBe(true)
    expect(b.pages.length % 4).toBe(0)
    expect(b.pages[b.pages.length - 1].kind).toBe('back')
    // a second import of the same page reuses it
    const again = apply(b, file({ memberId: 'b', memberName: 'Ben', other: 'Bye' }))
    expect(friendsPages(again)).toHaveLength(1)
    expect(notesOf(friendsPages(again)[0]).map((t) => t.text)).toEqual(['Thanks all\n— Asha', 'Bye\n— Ben'])
  })

  test('a date not in the book goes to the Anything else page, prefixed with its date', () => {
    const b = apply(book(), file({ notes: { '2024-11-03': 'Day one', '2024-12-25': 'Later' }, other: 'End' }))
    const other = friendsPages(b).find((p) => p.day === undefined)!
    expect(notesOf(other).map((t) => t.text)).toEqual(['25 Dec: Later\n— Asha', 'End\n— Asha'])
    expect(friendsPages(b).map(heading)).toEqual(['Notes from friends · Day 1', 'Notes from friends'])
  })

  test('notes too long for one page continue on a second page for the same day, none under 10 pt', () => {
    const long = 'word '.repeat(380).trim() // about 1,900 characters
    const b = apply(book(), file({ notes: { '2024-11-03': long } }))
    expect(friendsPages(b)).toHaveLength(1)
    let b2 = b
    for (const [id, name] of [['b', 'Ben'], ['c', 'Cy'], ['d', 'Di']]) {
      b2 = { ...b2, crew: b2.crew.some((m) => m.id === id) ? b2.crew : [...b2.crew, { id, name }] }
      b2 = apply(b2, file({ memberId: id, memberName: name, notes: { '2024-11-03': long } }))
    }
    const fp = friendsPages(b2).filter((p) => p.day === 1)
    expect(fp.length).toBeGreaterThan(1)
    for (const p of fp) for (const t of notesOf(p)) expect(t.sizePt).toBeGreaterThanOrEqual(10)
    expect(b2.pages.length % 4).toBe(0)
  })

  test('a wrong member id leaves the book as it was and gives the message', () => {
    const b = book()
    const f = file({ memberId: 'gone', notes: { '2024-11-03': 'x' } })
    expect(apply(b, f)).toBe(b)
    expect(friendNotesProblem(f, b)).toBe('This notes file is for another book or a crew member who has been removed.')
    expect(friendNotesProblem(file(), b)).toBeNull()
  })
})

describe('a note too tall for one page', () => {
  test('is split at word boundaries across pages: boxes inside the safe box, one signature, nothing lost', () => {
    const base = book()
    const small = { ...base, trim: { w: 210, h: 148, preset: 'A5-landscape' } } as Book
    const note = Array.from({ length: 200 }, (_, i) => `line${i}\nx`).join('\n').slice(0, 2000)
    const b = apply(small, file({ notes: { '2024-11-03': note } }))
    const fp = friendsPages(b).filter((p) => p.day === 1)
    const parts = fp.flatMap(notesOf)
    expect(parts.length).toBeGreaterThanOrEqual(2)
    for (const p of fp) {
      const side = pageSide(b.pages.indexOf(p))
      const s = safeBox(b, side)
      for (const t of notesOf(p)) {
        expect(t.noteBy).toBe('a')
        expect(t.sizePt).toBeGreaterThanOrEqual(10)
        expect(t.box.x).toBeGreaterThanOrEqual(s.x - 1e-6)
        expect(t.box.y + t.box.h).toBeLessThanOrEqual(s.y + s.h + 1e-6)
      }
    }
    const joined = parts.map((t) => t.text).join('')
    expect(joined).toBe(note + '\n— Asha')
    expect(joined.split('— Asha')).toHaveLength(2)
    expect(parts.slice(0, -1).every((t) => !t.text.includes('— Asha'))).toBe(true)
  })
})

describe('friendNotesSummary', () => {
  test('counts days and mentions a closing note only when there is one', () => {
    const d = (n: number) => Object.fromEntries(DATES.slice(0, n).map((x) => [x, 'n']))
    expect(friendNotesSummary(file({ notes: { ...d(3), '2024-11-06': 'n', '2024-11-07': 'n' }, other: 'bye' }), book())).toBe("Added Asha's notes: 5 days and a closing note.")
    expect(friendNotesSummary(file({ notes: d(1) }), book())).toBe("Added Asha's notes: 1 day.")
    expect(friendNotesSummary(file({ notes: d(2) }), book())).toBe("Added Asha's notes: 2 days.")
    expect(friendNotesSummary(file({ notes: d(1), other: 'x' }), book())).toBe("Added Asha's notes: 1 day and a closing note.")
    expect(friendNotesSummary(file({ other: 'x' }), book())).toBe("Added Asha's notes: a closing note.")
  })
  test("uses the member's current name in the book, not the name in the file", () => {
    const b = book({ crew: [{ id: 'a', name: 'Ashwini' }, { id: 'b', name: 'Ben' }] })
    expect(friendNotesSummary(file({ notes: { '2024-11-03': 'n' } }), b)).toBe("Added Ashwini's notes: 1 day.")
  })
})

describe('after the final review', () => {
  test("a friend's earlier notes survive importing their blank file, and nothing changes", () => {
    const b = apply(book(), file({ notes: { '2024-11-03': 'Great start' }, other: 'Bye' }))
    const again = apply(b, file({ notes: {}, other: '' }))
    expect(again).toBe(b)
    expect(friendsPages(again).flatMap(notesOf)).toHaveLength(2)
  })

  test('re-importing onto a kept page with no room makes a new page; every note box stays inside the safe box', () => {
    const b0 = apply(book(), file({ notes: { '2024-11-03': 'Great start' } }))
    const fp = friendsPages(b0)[0]
    const side = pageSide(b0.pages.indexOf(fp))
    const s = safeBox(b0, side)
    const sticker: Element = { id: 'st', type: 'sticker', stickerId: 's', box: { x: s.x, y: s.y + s.h - 3, w: 20, h: 3 }, rotation: 0 } as unknown as Element
    const kept = { ...b0, pages: b0.pages.map((p) => (p.id === fp.id ? { ...p, elements: [...p.elements, sticker] } : p)) }
    const b = apply(kept, file({ notes: { '2024-11-03': 'Second try' } }))
    const day1 = friendsPages(b).filter((p) => p.day === 1)
    expect(day1).toHaveLength(2)
    expect(notesOf(day1[0])).toHaveLength(0)
    expect(notesOf(day1[1]).map((t) => t.text)).toEqual(['Second try\n— Asha'])
    for (const p of day1) {
      const sb = safeBox(b, pageSide(b.pages.indexOf(p)))
      for (const t of notesOf(p)) {
        expect(t.box.y + t.box.h).toBeLessThanOrEqual(sb.y + sb.h + 1e-6)
        expect(t.box.y).toBeGreaterThanOrEqual(sb.y - 1e-6)
      }
    }
  })

  test('a monospace (Vintage) note box is taller than the same note in a proportional style', () => {
    const note = 'We walked up to the old temple and had tea with the monks while the clouds rolled in over the valley below us. '.repeat(2).trim()
    const heightIn = (theme: Book['theme']) => {
      const b = apply(book({ theme }), file({ notes: { '2024-11-03': note } }))
      return notesOf(friendsPages(b)[0])[0].box.h
    }
    expect(heightIn('vintage')).toBeGreaterThan(heightIn('minimal'))
  })
})
