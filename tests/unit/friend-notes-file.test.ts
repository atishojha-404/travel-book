// The friends' notes file: the page built for a friend, and reading back what returns (an untrusted file).
import { describe, expect, test } from 'vitest'
import { notesFileDays, notesFileHtml, notesFileName, readNotesFile, type NotesFile } from '../../src/core/friendNotes'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'

const photo = (id: string, photoId: string): Element =>
  ({ id, type: 'photo', photoId, box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, crop: { x: 0, y: 0, w: 1, h: 1 } }) as Element
const page = (id: string, day: number | undefined, elements: Element[]): Page =>
  ({ id, kind: 'content', background: 'lined', elements, ...(day !== undefined ? { day } : {}) })

const NASTY = 'a </script><script>alert(1)</script> <img src=x onerror=x> "quoted" \'single\' &   line\nbreak 🎉'
const file = (over: Partial<NotesFile> = {}): NotesFile => ({
  memberId: 'm1', memberName: 'Priya <b>', title: 'Nepal "24"',
  days: [{ date: '2024-11-03', label: 'Day 1 · 3 Nov · Kathmandu' }, { date: '2024-11-04', label: 'Day 2 · 4 Nov' }],
  notes: { '2024-11-03': NASTY }, other: 'Thanks </script> all', ...over,
})
const jsonBlock = (o: unknown) => `<html><script type="application/json" id="tb-notes">${JSON.stringify(o)}</script></html>`
const good = { kind: 'travel-book-notes', v: 1, memberId: 'm1', memberName: 'P', title: 'T', days: [{ date: '2024-11-03', label: 'L' }], notes: { '2024-11-03': 'hi' }, other: '' }

describe('notesFileHtml / readNotesFile', () => {
  test('round-trips notes holding script tags, markup, quotes, new lines and emoji', () => {
    const f = file()
    expect(readNotesFile(notesFileHtml(f))).toEqual({ ...f, notes: { '2024-11-03': NASTY.trim() } })
  })
  test('line and paragraph separators and an HTML comment opener round-trip', () => {
    const f = file({ notes: { '2024-11-03': 'a\u2028b\u2029c <!-- d' }, other: 'x\u2028<!--y' })
    expect(readNotesFile(notesFileHtml(f))).toEqual(f)
  })
  test('keeps at most 20 notes for dates that are not in the file\'s own days, and all those that are', () => {
    const notes: Record<string, string> = { '2024-11-03': 'day', '2024-11-04': 'day2' }
    for (let i = 1; i <= 30; i++) notes[`2025-01-${String(i).padStart(2, '0')}`] = `n${i}`
    const got = readNotesFile(jsonBlock({ ...good, days: [{ date: '2024-11-03', label: 'L' }, { date: '2024-11-04', label: 'L2' }], notes }))!
    const keys = Object.keys(got.notes)
    expect(keys.filter((k) => k.startsWith('2025-'))).toHaveLength(20)
    expect(got.notes['2024-11-03']).toBe('day')
    expect(got.notes['2024-11-04']).toBe('day2')
  })
  test('the page has the CSP meta, no web addresses, and no raw markup from a note', () => {
    const html = notesFileHtml(file())
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">`)
    expect(html).not.toMatch(/https?:/)
    expect(html).not.toContain('<img src=x')
    expect(html).not.toContain('<b>')
    expect(html.match(/<script/g)).toHaveLength(2) // the data block and the page script, nothing from the notes
    expect(html).not.toContain(' ')
  })
  test('a file saved by the page (JSON block replaced) is read again', () => {
    expect(readNotesFile(notesFileHtml(file({ notes: { '2024-11-04': 'x' }, other: '' })))?.notes).toEqual({ '2024-11-04': 'x' })
  })
  test('returns null for plain HTML, malformed JSON, wrong kind or v, non-string fields and bad dates', () => {
    expect(readNotesFile('<html><body>hello</body></html>')).toBeNull()
    expect(readNotesFile('')).toBeNull()
    expect(readNotesFile('<script type="application/json" id="tb-notes">{nope</script>')).toBeNull()
    expect(readNotesFile('<script type="application/json" id="tb-notes">{"kind":')).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, kind: 'other' }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, v: 2 }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, memberId: 5 }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, memberName: null }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, title: {} }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, other: 3 }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, notes: { '2024-11-03': 7 } }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, notes: ['x'] }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, notes: { 'tomorrow': 'x' } }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, notes: { '2024-02-31': 'x' } }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, days: [{ date: '2024-13-01', label: 'L' }] }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, days: [{ date: '2024-11-03' }] }))).toBeNull()
    expect(readNotesFile(jsonBlock({ ...good, days: 'x' }))).toBeNull()
    expect(readNotesFile(jsonBlock(null))).toBeNull()
    expect(readNotesFile(jsonBlock([good]))).toBeNull()
  })
  test('only the exact opening tag counts, and extra fields are ignored', () => {
    expect(readNotesFile(jsonBlock(good).replace('id="tb-notes"', 'id="other"'))).toBeNull()
    expect(Object.keys(readNotesFile(jsonBlock({ ...good, extra: 1 })) ?? {}).sort())
      .toEqual(['days', 'memberId', 'memberName', 'notes', 'other', 'title'])
  })
  test('cuts a 50,000-character note to 2,000, trims, and drops blank notes', () => {
    const r = readNotesFile(jsonBlock({ ...good, notes: { '2024-11-03': '  ' + 'x'.repeat(50_000), '2024-11-04': '   ' }, other: 'y'.repeat(50_000) }))
    expect(r?.notes['2024-11-03']).toHaveLength(2000)
    expect(r?.notes['2024-11-04']).toBeUndefined()
    expect(r?.other).toHaveLength(2000)
  })
  test('rejects too many days or notes, and input over 2 MB', () => {
    const days = Array.from({ length: 401 }, (_, i) => ({ date: `2024-01-01`, label: String(i) }))
    expect(readNotesFile(jsonBlock({ ...good, days }))).toBeNull()
    const notes = Object.fromEntries(Array.from({ length: 401 }, (_, i) => [`${2000 + i}-01-01`, 'x']))
    expect(readNotesFile(jsonBlock({ ...good, notes }))).toBeNull()
    expect(readNotesFile(jsonBlock(good) + ' '.repeat(2_000_001))).toBeNull()
  })
  test('a __proto__ key is not a date and turns the file away', () => {
    const text = `<script type="application/json" id="tb-notes">${JSON.stringify({ ...good, notes: {} }).replace('"notes":{}', '"notes":{"__proto__":"x"}')}</script>`
    expect(readNotesFile(text)).toBeNull()
  })
})

describe('notesFileDays', () => {
  const withPhotos = (): Book => ({
    ...newBook('Nepal', 'A'),
    photos: [
      { id: 'a', relPath: 'a.jpg', size: 1, takenAt: '2024-11-03T09:00:00', place: 'Kathmandu' },
      { id: 'b', relPath: 'b.jpg', size: 1, takenAt: '2024-11-05T09:00:00' },
      { id: 'c', relPath: 'c.jpg', size: 1, takenAt: null },
    ],
    pages: [page('p1', 1, [photo('1', 'a')]), page('p2', 2, [photo('2', 'b')]), page('p3', 3, [photo('3', 'c')]), page('p4', undefined, [])],
  })
  test('builds labels with and without a place, in day order, and leaves out a day with no real date', () => {
    expect(notesFileDays(withPhotos(), [])).toEqual([
      { date: '2024-11-03', label: 'Day 1 · 3 Nov · Kathmandu' },
      { date: '2024-11-05', label: 'Day 2 · 5 Nov' },
    ])
  })
})

describe('notesFileName', () => {
  test('makes names file-safe', () => {
    expect(notesFileName('for', 'Priya / K.')).toBe('notes-for-Priya-K.html')
    expect(notesFileName('from', '  सुमन  ')).toBe('notes-from-सुमन.html')
    expect(notesFileName('from', '../..\\')).toBe('notes-from-friend.html')
    expect(notesFileName('for', 'x'.repeat(200)).length).toBeLessThan(60)
  })
})
