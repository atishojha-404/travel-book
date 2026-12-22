import { describe, expect, it } from 'vitest'
import { newBook, type Book, type Page } from '../../src/core/model'
import {
  NAMED_FULL, VERSION_LIMITS, folderNameOf, pagesText, planAdd, planCap, reasonText, sameTrip, versionTime, versionsFor,
  type NewVersion, type Version, type VersionReason,
} from '../../src/platform/versions'

const page = (id: string): Page => ({ id, kind: 'content', background: 'plain', elements: [] })
const bookOf = (title = 'T', n = 2): Book => ({ ...newBook(title, 'A'), pages: Array.from({ length: n }, (_, i) => page(`p${i}`)) })
const NOW = new Date('2026-12-21T09:41:00')
let seq = 0
const ver = (over: Partial<Version> & { book?: Book } = {}): Version => {
  const book = over.book ?? bookOf()
  return { id: `v${++seq}`, folderName: 'Ladakh', folderKey: 'Ladakh|12|3400', savedAt: '2026-12-20T10:00:00.000Z', reason: 'auto', pages: book.pages.length, book, ...over }
}
const nv = (over: Partial<NewVersion> = {}): NewVersion => ({ folderKey: 'Ladakh|12|3400', reason: 'auto', book: bookOf(), ...over })

describe('folderNameOf', () => {
  it('takes everything before the last two bars', () => {
    expect(folderNameOf('Ladakh|12|3400')).toBe('Ladakh')
    expect(folderNameOf('A|B|3|9')).toBe('A|B')
    expect(folderNameOf('Ladakh')).toBe('Ladakh')
    expect(folderNameOf('Ladakh|12')).toBe('Ladakh|12')
  })
})

describe('planAdd', () => {
  it('stores a new version with its details', () => {
    const book = bookOf('T', 3)
    const r = planAdd([], nv({ book, label: '  Final  ', reason: 'named' }), NOW, 'id-1')
    expect(r.drop).toEqual([])
    expect(r.add).toEqual({ id: 'id-1', folderName: 'Ladakh', folderKey: 'Ladakh|12|3400', savedAt: NOW.toISOString(), reason: 'named', label: 'Final', pages: 3, book })
  })
  it('cuts the label to 60 and omits an empty one', () => {
    expect(planAdd([], nv({ reason: 'named', label: 'x'.repeat(80) }), NOW, 'a').add?.label).toBe('x'.repeat(60))
    expect(planAdd([], nv({ reason: 'named', label: '   ' }), NOW, 'a').add).not.toHaveProperty('label')
    expect(planAdd([], nv(), NOW, 'a').add).not.toHaveProperty('label')
  })
  it('skips an auto or before-* identical to the newest of the folder', () => {
    const newest = ver({ savedAt: '2026-12-21T08:00:00.000Z' })
    for (const reason of ['auto', 'before-build'] as VersionReason[]) {
      expect(planAdd([newest], nv({ reason }), NOW, 'a').add).toBeNull()
    }
  })
  it('compares books in canonical form, so key order does not make a copy', () => {
    const b = bookOf()
    const reordered = Object.fromEntries(Object.entries(b).reverse()) as unknown as Book
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(b))
    expect(planAdd([ver({ book: reordered, savedAt: '2026-12-21T08:00:00.000Z' })], nv({ book: b }), NOW, 'a').add).toBeNull()
  })
  it('relabels the newest auto version when a before-* of the identical book is skipped', () => {
    const newest = ver({ id: 'n', savedAt: '2026-12-21T08:00:00.000Z' })
    expect(planAdd([newest], nv({ reason: 'before-build' }), NOW, 'a')).toEqual({ add: null, drop: [], relabel: { id: 'n', reason: 'before-build' } })
  })
  it('does not relabel a newest that is not auto, nor for an auto that is skipped', () => {
    const before = ver({ id: 'n', reason: 'before-style', savedAt: '2026-12-21T08:00:00.000Z' })
    expect(planAdd([before], nv({ reason: 'before-build' }), NOW, 'a')).toEqual({ add: null, drop: [] })
    const auto = ver({ id: 'n', savedAt: '2026-12-21T08:00:00.000Z' })
    expect(planAdd([auto], nv({ reason: 'auto' }), NOW, 'a')).toEqual({ add: null, drop: [] })
  })
  it('always stores a named one, even when identical', () => {
    expect(planAdd([ver()], nv({ reason: 'named' }), NOW, 'a').add).not.toBeNull()
  })
  it('stores when identical only to an older version', () => {
    const older = ver({ savedAt: '2026-12-19T08:00:00.000Z' })
    const newest = ver({ savedAt: '2026-12-21T08:00:00.000Z', book: bookOf('Other', 5) })
    expect(planAdd([newest, older], nv(), NOW, 'a').add).not.toBeNull()
  })
  it('stores when identical but in another folder name', () => {
    expect(planAdd([ver({ folderName: 'Spiti' })], nv(), NOW, 'a').add).not.toBeNull()
  })
  it('drops the oldest unnamed of the folder past 30', () => {
    const existing = Array.from({ length: 30 }, (_, i) =>
      ver({ id: `u${i}`, savedAt: new Date(2026, 11, 1, 0, i).toISOString(), book: bookOf(`B${i}`) }))
    existing.push(ver({ id: 'named-old', reason: 'named', savedAt: '2020-01-01T00:00:00.000Z', book: bookOf('N') }))
    existing.push(ver({ id: 'other-old', folderName: 'Spiti', savedAt: '2020-01-01T00:00:00.000Z', book: bookOf('O') }))
    const r = planAdd(existing, nv({ book: bookOf('new') }), NOW, 'a')
    expect(r.add).not.toBeNull()
    expect(r.drop).toEqual(['u0'])
    expect(VERSION_LIMITS.unnamed).toBe(30)
  })
  it('refuses the 21st named version', () => {
    const existing = Array.from({ length: 20 }, (_, i) => ver({ reason: 'named', label: `n${i}` }))
    const r = planAdd(existing, nv({ reason: 'named', label: 'more' }), NOW, 'a')
    expect(r).toEqual({ add: null, drop: [], refused: NAMED_FULL })
    expect(NAMED_FULL).toBe('You have 20 named versions; delete one to save another.')
  })
})

const photos = (prefix: string, n: number): Book['photos'] =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, relPath: `${prefix}${i}.jpg`, size: 1000 + i, takenAt: null }))
const withShots = (title: string, prefix: string, n: number): Book => ({ ...bookOf(title), photos: photos(prefix, n) })

describe('planAdd counts per trip, not per folder name', () => {
  const many = (n: number, over: (i: number) => Partial<Version>) =>
    Array.from({ length: n }, (_, i) => ver({ id: `m${i}`, savedAt: new Date(2026, 11, 1, 0, i).toISOString(), ...over(i) }))

  it('two trips in same-named folders each keep 30 unnamed and 20 named', () => {
    const other = [
      ...many(30, (i) => ({ id: `o${i}`, folderKey: 'Ladakh|40|9', book: withShots(`O${i}`, 'other', 40) })),
      ...many(20, (i) => ({ id: `on${i}`, reason: 'named', folderKey: 'Ladakh|40|9', book: withShots(`O${i}`, 'other', 40) })),
    ]
    const mine = many(30, (i) => ({ book: withShots(`B${i}`, 'mine', 12) }))
    expect(planAdd(other, nv({ book: withShots('new', 'mine', 12) }), NOW, 'a').drop).toEqual([])
    expect(planAdd([...other, ...mine], nv({ book: withShots('new', 'mine', 12) }), NOW, 'a').drop).toEqual(['m0'])
    expect(planAdd(other, nv({ reason: 'named', book: withShots('new', 'mine', 12) }), NOW, 'a').add).not.toBeNull()
  })
  it('a trip with photos added keeps one set of limits, whichever book has more photos', () => {
    for (const [before, after] of [[4, 100], [100, 4]]) {
      const old = many(30, (i) => ({ folderKey: `Ladakh|${before}|1`, book: withShots(`B${i}`, 'mine', before) }))
      expect(planAdd(old, nv({ folderKey: `Ladakh|${after}|2`, book: withShots('new', 'mine', after) }), NOW, 'a').drop).toEqual(['m0'])
    }
  })
  it('a later book with few photos matches only when all of them are in the old one', () => {
    const old = { folderKey: 'Ladakh|40|9', photos: photos('other', 40) }
    const open = (ps: Book['photos']) => ({ folderKey: 'Ladakh|2|1', photos: ps })
    expect(sameTrip(old, open([...photos('other', 1), ...photos('mine', 1)]))).toBe(false)
    expect(sameTrip(old, open(photos('other', 2)))).toBe(true)
    expect(sameTrip(old, open([...photos('other', 4), ...photos('mine', 4)]))).toBe(false)
    expect(sameTrip(old, open([...photos('other', 5), ...photos('mine', 9)]))).toBe(true)
  })
  it('after the clock was set back, the version added just before is not the one dropped', () => {
    const kept: Version[] = many(30, (i) => ({ book: bookOf(`B${i}`) }))
    const back = new Date(2025, 0, 1)
    const first = planAdd(kept, nv({ book: bookOf('first') }), back, 'first')
    expect(first.drop).toEqual(['m0'])
    expect(first.add?.savedAt).toBe(back.toISOString()) // the time shown stays the clock's
    const second = planAdd([...kept.slice(1), first.add!], nv({ book: bookOf('second') }), back, 'second')
    expect(second.drop).toEqual(['m1'])
    expect(versionsFor([...kept, first.add!, second.add!], 'Ladakh', () => true).slice(0, 2).map((v) => v.id)).toEqual(['second', 'first'])
  })
  it('an identical newest version of another trip does not stop this one being kept', () => {
    const v = ver({ folderKey: 'Ladakh|9|9', savedAt: '2026-12-21T08:00:00.000Z' })
    expect(planAdd([v], nv(), NOW, 'a').add).not.toBeNull()
  })
  it('a book without photos is of the same trip only by its folder key', () => {
    const none = { folderKey: 'Ladakh|1|1', photos: [] }
    expect(sameTrip(none, { folderKey: 'Ladakh|1|1', photos: photos('a', 3) })).toBe(true)
    expect(sameTrip(none, { folderKey: 'Ladakh|2|2', photos: photos('a', 3) })).toBe(false)
    expect(sameTrip(none, { folderKey: 'Ladakh|2|2', photos: [] })).toBe(false)
  })
})

describe('planCap', () => {
  const row = (key: string, min: number, folderKey = 'A|1|1', named = false) =>
    ({ key, savedAt: new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString(), folderKey, named })
  const rows = (n: number, folderKey: string, from: number, named = false) =>
    Array.from({ length: n }, (_, i) => row(`${folderKey}-${named ? 'n' : ''}${i}`, from + i, folderKey, named))

  it('has the limits of the design', () => {
    expect(VERSION_LIMITS).toMatchObject({ unnamed: 30, named: 20, total: 200, floor: 5 })
  })
  it('drops nothing at 200, and the oldest first past it, of any trip', () => {
    const index = [...rows(100, 'B', 50), ...rows(100, 'A', 0)]
    expect(planCap(index, 'B-99')).toEqual([])
    expect(planCap([...rows(3, 'C', 9000), ...index], 'C-2')).toEqual(['A-0', 'A-1', 'A-2'])
  })
  it('keeps and does not count named versions', () => {
    expect(planCap([...rows(50, 'A', 0, true), ...rows(200, 'A', 100)], 'A-199')).toEqual([])
    expect(planCap([...rows(50, 'A', 0, true), ...rows(201, 'A', 100)], 'A-200')).toEqual(['A-0'])
  })
  it('keeps the one just added even when a wrong clock makes it the oldest', () => {
    expect(planCap([row('new', -99), ...rows(200, 'A', 0)], 'new')).toEqual(['A-0'])
  })
  it('keeps the newest 5 of each folder key, so many trips can go over 200', () => {
    const trips = Array.from({ length: 41 }, (_, t) => rows(5, `T${t}`, t * 10)).flat()
    expect(planCap(trips, 'T40-4')).toEqual([])
    expect(planCap([...trips, ...rows(7, 'Z', 9000)], 'Z-6')).toEqual(['Z-0', 'Z-1'])
  })
})

describe('versionsFor', () => {
  it('keeps the same name that belongs, newest first', () => {
    const a = ver({ id: 'a', savedAt: '2026-12-01T00:00:00.000Z' })
    const b = ver({ id: 'b', savedAt: '2026-12-03T00:00:00.000Z' })
    const c = ver({ id: 'c', savedAt: '2026-12-02T00:00:00.000Z' })
    const other = ver({ id: 'o', folderName: 'Ladakh 2' })
    const no = ver({ id: 'n', book: bookOf('No') })
    const out = versionsFor([a, other, b, no, c], 'Ladakh', (bk) => bk.title !== 'No')
    expect(out.map((v) => v.id)).toEqual(['b', 'c', 'a'])
  })
})

describe('versionsFor ties', () => {
  it('keeps equal savedAt versions without throwing', () => {
    const a = ver({ id: 'a' }), b = ver({ id: 'b' })
    expect(versionsFor([a, b], 'Ladakh', () => true).map((v) => v.id).sort()).toEqual(['a', 'b'])
  })
})

describe('texts', () => {
  it('reasonText', () => {
    const t = (reason: VersionReason) => reasonText({ reason })
    expect(t('auto')).toBe('Every 10 minutes')
    expect(t('before-build')).toBe('Before rebuilding the layout')
    expect(t('before-page-size')).toBe('Before changing the page size')
    expect(t('before-style')).toBe('Before changing the style')
    expect(t('before-notes')).toBe("Before bringing in friends' notes")
    expect(t('before-fresh')).toBe('Before starting fresh')
    expect(t('before-restore')).toBe('Before restoring a version')
    expect(reasonText({ reason: 'named', label: 'Final' })).toBe('Final')
  })
  it('versionTime and pagesText', () => {
    expect(versionTime('2026-12-21T09:41:00')).toBe('21 Dec, 09:41')
    expect(versionTime('2026-09-05T07:05:00')).toBe('5 Sep, 07:05')
    expect(versionTime('2026-01-02T00:00:00')).toBe('2 Jan, 00:00')
    expect(pagesText(1)).toBe('1 page')
    expect(pagesText(48)).toBe('48 pages')
  })
})
