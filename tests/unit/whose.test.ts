// Whose photos are below which folder of the trip: names, clocks apart, and names that come and go.
import { describe, expect, it } from 'vitest'
import { correctedTime, dayOf, type MediaItem } from '../../src/core/media'
import { newBook, type Book, type PersonFolder } from '../../src/core/model'
import { setCameraOffset } from '../../src/core/ops'
import { datedItems } from '../../src/core/photoDates'
import { parseProject, relink, toJson } from '../../src/core/serialize'
import {
  MAX_PEOPLE, cameraLabel, daysMoved, folderNameFor, moveNames, nameFolder, namesWithPhotos, personOf, putNames, subfolders, unnameFolder, withPeople,
} from '../../src/core/whose'

let size = 1000
const item = (relPath: string, camera: string | null = 'Pixel 7', takenAt: string | null = '2024-11-05T23:30:00', extra: Partial<MediaItem> = {}): MediaItem =>
  ({ id: relPath, relPath, size: size++, kind: 'jpg', takenAt, camera, orientation: 1, width: 4000, height: 3000, ...extra })
const bookOf = (items: MediaItem[], extra: Partial<Book> = {}): Book =>
  ({ ...newBook('T', 'A'), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: i.size, takenAt: i.takenAt })), ...extra })
const ravi: PersonFolder = { path: 'Ravi/', name: 'Ravi' }, meera: PersonFolder = { path: 'Meera/', name: 'Meera' }
const daysIn = (b: Book, raw: MediaItem[]) => datedItems(withPeople(raw, b.folders), b).map((i) => dayOf(i, b.cameraOffsetsMin))
/** The same photo under another path. */
const at = (i: MediaItem, relPath: string): MediaItem => ({ ...i, id: relPath, relPath })

describe('whose a photo is', () => {
  it('is told by the longest path that begins its own', () => {
    const inner = { path: 'Ravi/Meera/', name: 'Meera' }
    expect(personOf('Ravi/a.jpg', [ravi, inner])).toBe(ravi)
    expect(personOf('Ravi/Meera/a.jpg', [ravi, inner])).toBe(inner)
    expect(personOf('Ravi/Meera/a.jpg', [inner, ravi])).toBe(inner)
    for (const p of ['a.jpg', 'Ravi 2/a.jpg', 'ravi/a.jpg', 'x/Ravi/a.jpg']) expect(personOf(p, [ravi, inner])).toBeNull()
    expect(personOf('Ravi/a.jpg')).toBeNull()
  })
  it('is noted on the photo and before its camera, and leaves the others as they are', () => {
    const raw = [item('a.jpg'), item('Ravi/b.jpg'), item('Ravi/sent.jpg', null), item('Ravi/c.jpg', 'Pixel 7', null, { from: 'x/' })]
    const out = withPeople(raw, [ravi])
    expect(out.map((i) => [i.from, i.camera])).toEqual([[undefined, 'Pixel 7'], ['Ravi/', 'Ravi/Pixel 7'], ['Ravi/', null], ['x/', 'Pixel 7']])
    expect(out[0]).toBe(raw[0])
    expect(out[3]).toBe(raw[3])
    expect(raw[1].camera).toBe('Pixel 7')
    expect(withPeople(out, [ravi])).toBe(out)
  })
  it('the same list where nobody is named', () => {
    const raw = [item('Ravi/b.jpg')]
    expect(withPeople(raw)).toBe(raw)
    expect(withPeople(raw, [])).toBe(raw)
    expect(withPeople(raw, [meera])).toBe(raw)
  })
  it('a camera is called by its name and whose it is', () => {
    expect(cameraLabel('Ravi/Pixel 7', [ravi])).toBe('Pixel 7 (Ravi)')
    expect(cameraLabel('Pixel 7', [ravi])).toBe('Pixel 7')
    expect(cameraLabel('Ravi/Pixel 7')).toBe('Ravi/Pixel 7')
  })
  it('lists the top folders that hold photos', () => {
    expect(subfolders([item('a.jpg'), item('Ravi/a.jpg'), item('Ravi/2/b.jpg'), item('Day 1/c.jpg')])).toEqual([{ path: 'Day 1/', count: 1 }, { path: 'Ravi/', count: 2 }])
    expect(subfolders([item('a.jpg')])).toEqual([])
  })
})

describe('naming a folder', () => {
  const raw = [item('a.jpg'), item('Ravi/b.jpg'), item('Ravi/c.jpg', 'Canon')]
  it('keeps every photo on its day, and lets its clock be set apart', () => {
    const before = setCameraOffset('Pixel 7', 60)(bookOf(raw))
    const named = nameFolder('Ravi/', 'Ravi', ['Pixel 7', 'Canon'])(before)
    expect(named.folders).toEqual([ravi])
    expect(named.cameraOffsetsMin).toEqual({ 'Pixel 7': 60, 'Ravi/Pixel 7': 60 })
    expect(daysIn(named, raw)).toEqual(daysIn(before, raw))
    expect(daysMoved(raw, before, named)).toBe(0)
    const apart = setCameraOffset('Ravi/Pixel 7', 0)(named)
    expect(daysIn(apart, raw)).toEqual(['2024-11-06', '2024-11-05', '2024-11-05'])
  })
  it('copies no correction for a folder made for a friend, and none over one that is there', () => {
    const b = bookOf(raw, { cameraOffsetsMin: { 'Pixel 7': 60, 'Ravi/Canon': 5, Canon: 9 } })
    expect(nameFolder('Ravi/', 'Ravi', [])(b).cameraOffsetsMin).toBe(b.cameraOffsetsMin)
    expect(nameFolder('Ravi/', 'Ravi', ['Canon'])(b).cameraOffsetsMin).toEqual(b.cameraOffsetsMin)
  })
  it('a new name changes no clock, also one set right since', () => {
    const b = bookOf(raw, { cameraOffsetsMin: { 'Pixel 7': 60 }, folders: [ravi, meera] })
    const next = nameFolder('Ravi/', '  Ravi\n Kumar ', ['Pixel 7'])(b)
    expect(next.folders).toEqual([{ path: 'Ravi/', name: 'Ravi Kumar' }, meera])
    expect(next.cameraOffsetsMin).toBe(b.cameraOffsetsMin)
    expect(nameFolder('Ravi/', 'Ravi', ['Pixel 7'])(b)).toBe(b)
  })
  it('a folder inside a named one takes the corrections it had there', () => {
    const deep = [item('Ravi/Meera/a.jpg')]
    const b = bookOf(deep, { folders: [ravi], cameraOffsetsMin: { 'Pixel 7': 5, 'Ravi/Pixel 7': 60 } })
    const next = nameFolder('Ravi/Meera/', 'Meera', ['Pixel 7'])(b)
    expect(next.cameraOffsetsMin['Ravi/Meera/Pixel 7']).toBe(60)
    expect(daysMoved(deep, b, next)).toBe(0)
  })
  it('refuses what would be dropped on reading: no name, no such path, too many', () => {
    const b = bookOf(raw)
    for (const [p, n] of [['Ravi/', ' '], ['Ravi', 'Ravi'], ['', 'Ravi'], ['/', 'Ravi'], ['../', 'Ravi'], ['a//b/', 'Ravi']]) expect(nameFolder(p, n, [])(b)).toBe(b)
    const full = bookOf(raw, { folders: Array.from({ length: MAX_PEOPLE }, (_, i) => ({ path: `f${i}/`, name: `N${i}` })) })
    expect(nameFolder('Ravi/', 'Ravi', [])(full)).toBe(full)
    expect(nameFolder('f3/', 'Ravi', [])(full).folders![3].name).toBe('Ravi')
    const long = nameFolder('Ravi/', 'र'.repeat(80), [])(b)
    expect([...long.folders![0].name]).toHaveLength(60)
    expect(parseProject(toJson(long)).book.folders).toEqual(long.folders)
  })
  it('a camera called like something every object has brings no correction along', () => {
    for (const c of ['__proto__', 'constructor', 'toString']) {
      const b = bookOf([item('Ravi/b.jpg', c)]), next = nameFolder('Ravi/', 'Ravi', [c])(b)
      expect(next.cameraOffsetsMin).toBe(b.cameraOffsetsMin)
      expect(parseProject(toJson(next)).book).toEqual(next)
    }
  })
  it('taking the name away takes its corrections, tells of days that change, and leaves no trace', () => {
    const b = nameFolder('Ravi/', 'Ravi', [])(bookOf(raw)), set = setCameraOffset('Ravi/Pixel 7', 60)(setCameraOffset('Pixel 7', 5)(b))
    const gone = unnameFolder('Ravi/')(set)
    expect('folders' in gone).toBe(false)
    expect(gone.cameraOffsetsMin).toEqual({ 'Pixel 7': 5 })
    expect(daysMoved(raw, set, gone)).toBe(1)
    expect(unnameFolder('Meera/')(b)).toBe(b)
    expect(toJson(unnameFolder('Ravi/')(b))).toBe(toJson(bookOf(raw)))
  })
  it('leaves the corrections of a named folder inside it', () => {
    const b = bookOf(raw, { folders: [ravi, { path: 'Ravi/Meera/', name: 'Meera' }], cameraOffsetsMin: { 'Ravi/A': 1, 'Ravi/Meera/A': 2 } })
    expect(unnameFolder('Ravi/')(b).cameraOffsetsMin).toEqual({ 'Ravi/Meera/A': 2 })
  })
})

describe('names that come and go', () => {
  const own = item('a.jpg'), r1 = item('Ravi/DCIM/1.jpg', 'Pixel 7', '2024-11-05T10:00:00'), r2 = item('Ravi/DCIM/2.jpg', 'Pixel 7', '2024-11-05T11:00:00')
  const before = bookOf([own, r1, r2], { folders: [ravi], cameraOffsetsMin: { 'Pixel 7': 5, 'Ravi/Pixel 7': 60 } })
  const found = (b: Book, now: MediaItem[]) => { const l = relink(b, now); return moveNames(l.book, l.relinked, now) }
  it('a renamed folder takes its name and corrections along', () => {
    for (const to of ['Ravi Kumar/', 'Friends/Ravi/', 'ravi/']) {
      const now = [own, at(r1, `${to}DCIM/1.jpg`), at(r2, `${to}DCIM/2.jpg`)], { book, lost } = found(before, now)
      expect(lost).toEqual([])
      expect(book.folders).toEqual([{ path: to, name: 'Ravi' }])
      expect(book.cameraOffsetsMin).toEqual({ 'Pixel 7': 5, [`${to}Pixel 7`]: 60 })
      expect(now.map((i) => correctedTime(withPeople([i], book.folders)[0], book.cameraOffsetsMin))).toEqual([own, r1, r2].map((i) => correctedTime(withPeople([i], [ravi])[0], before.cameraOffsetsMin)))
    }
  })
  it('also when the photos lie otherwise in it', () => {
    expect(found(before, [own, at(r1, 'R/x/1.jpg'), at(r2, 'R/y/2.jpg')]).book.folders).toEqual([{ path: 'R/', name: 'Ravi' }])
  })
  it('also when only a folder inside it was moved out, or into a folder with photos of others', () => {
    const day = item('Day 1/own.jpg'), b = { ...before, photos: [...before.photos, ...bookOf([day]).photos] }
    for (const to of ['DCIM/', 'Day 1/DCIM/']) {
      const { book, lost } = found(b, [own, day, at(r1, `${to}1.jpg`), at(r2, `${to}2.jpg`)])
      expect(lost).toEqual([])
      expect(book.folders).toEqual([{ path: to, name: 'Ravi' }])
      expect(book.cameraOffsetsMin).toEqual({ 'Pixel 7': 5, [`${to}Pixel 7`]: 60 })
    }
  })
  it('stays, when two folders inside it were moved out', () => {
    const w = item('Ravi/WhatsApp/3.jpg', null, '2024-11-05T12:00:00'), b = { ...before, photos: [...before.photos, ...bookOf([w]).photos] }
    const { book, lost } = found(b, [own, at(r1, 'DCIM/1.jpg'), at(r2, 'DCIM/2.jpg'), at(w, 'WhatsApp/3.jpg')])
    expect([book.folders, lost]).toEqual([[ravi], ['Ravi']])
  })
  describe('with one named folder in another', () => {
    const inner: PersonFolder = { path: 'Ravi/Meera/', name: 'Meera' }
    const r = item('Ravi/8.jpg', 'Pixel 7', '2024-11-05T21:00:00'), m = item('Ravi/Meera/9.jpg', 'Pixel 7', '2024-11-05T20:00:00')
    const cases: [string, MediaItem[], [string, string], string[]][] = [
      ['both renamed', [at(r, 'R/8.jpg'), at(m, 'R/Meera/9.jpg')], ['R/', 'R/Meera/'], []],
      ['the outer renamed and the inner moved out', [at(r, 'Ravi K/8.jpg'), at(m, 'Meera/9.jpg')], ['Ravi K/', 'Meera/'], []],
      ['the outer photos gone and the inner moved out', [at(m, 'Priya/9.jpg')], ['Ravi/', 'Priya/'], ['Ravi']],
      ['the outer photos gone and the inner there', [m], ['Ravi/', 'Ravi/Meera/'], ['Ravi']],
      ['the outer moved out and the inner there', [at(r, 'R/8.jpg'), m], ['R/', 'Ravi/Meera/'], []],
      ['the inner moved out and the outer there', [r, at(m, 'Meera/9.jpg')], ['Ravi/', 'Meera/'], []],
      ['both put together', [at(r, 'All/8.jpg'), at(m, 'All/9.jpg')], ['Ravi/', 'Ravi/Meera/'], ['Ravi', 'Meera']],
    ]
    for (const [what, now, [toRavi, toMeera], gone] of cases) it(`each goes by its own photos: ${what}`, () => {
      for (const folders of [[ravi, inner], [inner, ravi]]) {
        const { book, lost } = found(bookOf([own, r, m], { folders, cameraOffsetsMin: { 'Ravi/Pixel 7': 60, 'Ravi/Meera/Pixel 7': 30 } }), [own, ...now])
        expect(book.folders).toEqual(folders.map((f) => ({ ...f, path: f === ravi ? toRavi : toMeera })))
        expect(book.cameraOffsetsMin).toEqual({ [`${toRavi}Pixel 7`]: 60, [`${toMeera}Pixel 7`]: 30 })
        expect([...lost].sort()).toEqual([...gone].sort())
      }
    })
    it('an outer one that never had photos of its own is not missed while the inner is there', () => {
      expect(found(bookOf([own, m], { folders: [ravi, inner] }), [own, m]).lost).toEqual([])
    })
  })
  it('stays while a photo is at the old path', () => {
    expect(found(before, [own, r1, at(r2, 'R/DCIM/2.jpg')])).toEqual({ book: expect.objectContaining({ folders: [ravi] }), lost: [] })
    const now = [own, r1, r2]
    expect(moveNames(before, [], now).book).toBe(before)
  })
  it('stays, and is told, when the photos are gone, apart, in the trip folder itself, or among photos of others', () => {
    const day = item('Day 1/own.jpg'), mixed = { ...before, photos: [...before.photos, ...bookOf([day]).photos] }
    const cases: [Book, MediaItem[]][] = [
      [before, [own]],
      [before, [own, at(r1, 'X/1.jpg'), at(r2, 'Y/2.jpg')]],
      [before, [own, at(r1, '1.jpg'), at(r2, '2.jpg')]],
      [mixed, [own, day, at(r1, 'Day 1/1.jpg'), at(r2, 'Day 1/2.jpg')]],
    ]
    for (const [b, now] of cases) {
      const { book, lost } = found(b, now)
      expect(lost).toEqual(['Ravi'])
      expect(book.folders).toEqual([ravi])
      expect(book.cameraOffsetsMin).toBe(before.cameraOffsetsMin)
    }
  })
  it('two people whose photos were put together keep their names where they were', () => {
    const m = item('Meera/3.jpg', 'Canon', '2024-11-05T12:00:00'), b = bookOf([own, r1, m], { folders: [ravi, meera] })
    const { book, lost } = found(b, [own, at(r1, 'All/1.jpg'), at(m, 'All/3.jpg')])
    expect(lost).toEqual(['Ravi', 'Meera'])
    expect(book.folders).toEqual([ravi, meera])
  })
  it('without names nothing happens', () => {
    const b = bookOf([own])
    expect(moveNames(b, [{ from: 'x/a.jpg', to: 'a.jpg' }], [own])).toEqual({ book: b, lost: [] })
  })

  it('a restored version keeps the names there are now, and its own days', () => {
    const raw = [own, item('Ravi/b.jpg')], version = bookOf(raw, { cameraOffsetsMin: { 'Pixel 7': 60 } })
    const back = putNames([ravi], raw)(version)
    expect(back.folders).toEqual([ravi])
    expect(daysMoved(raw, version, back)).toBe(0)
  })
  it('a photo the version did not know is not given the owner\'s correction', () => {
    const raw = [own, item('Ravi/b.jpg')], version = bookOf([own], { cameraOffsetsMin: { 'Pixel 7': 60 } })
    expect(putNames([ravi], raw)(version).cameraOffsetsMin).toEqual({ 'Pixel 7': 60 })
  })
  it('a name of the version that is no longer given goes, one with a new name takes that, and the order is today\'s', () => {
    const raw = [item('Ravi/b.jpg'), item('Meera/c.jpg'), item('Old/d.jpg')]
    const version = bookOf(raw, { folders: [{ path: 'Old/', name: 'Old' }, { path: 'Meera/', name: 'M' }], cameraOffsetsMin: { 'Old/Pixel 7': 5, 'Meera/Pixel 7': 6 } })
    const back = putNames([ravi, meera], raw)(version)
    expect(back.folders).toEqual([ravi, meera])
    expect(back.cameraOffsetsMin).toEqual({ 'Meera/Pixel 7': 6 })
    expect(putNames([ravi, meera], raw)(back)).toBe(back)
    expect('folders' in putNames(undefined, raw)(version)).toBe(false)
    expect(putNames(undefined, raw)(bookOf(raw))).toEqual(bookOf(raw))
  })
  it('a version named inside out keeps its days', () => {
    const raw = [item('Ravi/a.jpg', 'Canon'), item('Ravi/Meera/b.jpg')], version = bookOf(raw, { cameraOffsetsMin: { 'Pixel 7': 60 } })
    const names = [ravi, { path: 'Ravi/Meera/', name: 'Meera' }]
    expect(daysMoved(raw, version, putNames(names, raw)(version))).toBe(0)
  })
  it('starting fresh keeps the names of folders with photos', () => {
    expect(namesWithPhotos([ravi, meera], [own, r1])).toEqual([ravi])
    expect(namesWithPhotos(undefined, [own])).toEqual([])
  })
})

describe('the name of a folder made for someone', () => {
  it('is the person\'s where every system takes it', () => {
    for (const n of ['Ravi', 'रवि', 'Dr. Ravi', 'Zoë', '李雷']) expect(folderNameFor(n, [])).toBe(n)
  })
  it('has nothing in it that Windows, macOS or Linux refuse', () => {
    const cases: [string, string][] = [
      ['Ravi/Meera', 'Ravi Meera'], ['a<b>:"\\|?*c', 'a b c'], ['.ravi', 'ravi'], ['..', 'Friend'], ['???', 'Friend'], [' Ravi. . ', 'Ravi'],
      ['Ra\u0000vi\n2', 'Ra vi 2'], ['Zoe\u0308', 'Zoë'], ['CON', 'CON 2'], ['com1', 'com1 2'], ['LPT¹', 'LPT¹ 2'], ['con.ravi', 'con ravi'], ['nul .x.y', 'nul x y'],
      ['ravi.lnk', 'ravi lnk'], ['\ud800Ravi', 'Ravi'], ['Ravi\u202e', 'Ravi'],
    ]
    for (const [n, want] of cases) expect(folderNameFor(n, []), JSON.stringify(n)).toBe(want)
  })
  it('is none the app uses or that is taken, whatever the case or the way its letters are written', () => {
    expect(folderNameFor('exports', [])).toBe('exports 2')
    expect(folderNameFor('Versions', [])).toBe('Versions 2')
    expect(folderNameFor('STICKERS', [])).toBe('STICKERS 2')
    expect(folderNameFor('travelbook.json', [])).toBe('travelbook.json 2')
    expect(folderNameFor('Ravi', new Set(['ravi', 'RAVI 2']))).toBe('Ravi 3')
    expect(folderNameFor('Zoë', ['Zoe\u0308'])).toBe('Zoë 2')
  })
  it('is short enough, also in letters that take more room, and keeps them whole', () => {
    expect(folderNameFor('a'.repeat(60), [])).toBe('a'.repeat(60))
    const bytes = (s: string) => new TextEncoder().encode(s).length
    for (const n of ['नि'.repeat(60), '👩‍👩‍👧'.repeat(60), 'a'.repeat(500)]) {
      const got = folderNameFor(n, [folderNameFor(n, [])])
      expect(bytes(got)).toBeLessThanOrEqual(130)
      expect(got.endsWith(' 2')).toBe(true)
      expect(n.startsWith(got.slice(0, -2))).toBe(true)
    }
    expect(folderNameFor('👩‍👩‍👧'.repeat(60), []).length % '👩‍👩‍👧'.length).toBe(0)
  })
})

describe('kept with the book', () => {
  const b = bookOf([item('a.jpg')])
  const read = (folders: unknown) => parseProject(JSON.stringify({ ...b, folders })).book
  it('saved and opened', () => {
    const named = { ...b, folders: [ravi, { path: 'Friends/Zoë/', name: 'Zoë' }] }
    expect(parseProject(toJson(named)).book).toEqual(named)
  })
  it('a book without names is written as before', () => {
    expect(toJson(b)).not.toContain('folders')
    expect('folders' in parseProject(toJson(b)).book).toBe(false)
    expect(toJson(parseProject(toJson(b)).book)).toBe(toJson(b))
  })
  it('what is damaged is dropped, never the book', () => {
    for (const bad of [null, 7, 'Ravi/', {}, [], [null, 1, [], {}], [{ path: 'Ravi/' }], [{ name: 'Ravi' }], [{ path: 'x'.repeat(300_000), name: 'x'.repeat(300_000) }]]) expect('folders' in read(bad)).toBe(false)
    expect(read([
      { path: 'Ravi/', name: ' Ravi ', extra: 1 }, { path: 'Ravi/', name: 'Again' }, { path: 'Meera', name: 'Meera' }, { path: '/x/', name: 'X' }, { path: 'a/../b/', name: 'X' },
      { path: './', name: 'X' }, { path: 'x/', name: '' }, { path: 'x/', name: 'x'.repeat(61) }, { path: 3, name: 'X' }, meera,
    ]).folders).toEqual([ravi, meera])
    expect(read(Array.from({ length: 30 }, (_, i) => ({ path: `${i}/`, name: 'N' }))).folders).toHaveLength(MAX_PEOPLE)
  })
})

describe('an accent written in the two ways there are', () => {
  // Some drives take a name apart: e and an accent, where the name that was given has é as one.
  const one = 'Jos\u00e9/', two = 'Jose\u0301/', jose: PersonFolder = { path: one, name: 'Jos\u00e9' }
  const raw = [item('a.jpg'), item(`${two}b.jpg`), item(`${two}DCIM/c.jpg`)]
  it('is one folder, and the clock goes on being his', () => {
    const b = bookOf(raw, { folders: [jose], cameraOffsetsMin: { [`${one}Pixel 7`]: 60 } })
    expect(withPeople(raw, b.folders).map((i) => [i.from, i.camera])).toEqual([[undefined, 'Pixel 7'], [one, `${one}Pixel 7`], [one, `${one}Pixel 7`]])
    expect(daysIn(b, raw)).toEqual(['2024-11-05', '2024-11-06', '2024-11-06'])
    expect(namesWithPhotos([jose], raw)).toEqual([jose])
    expect(cameraLabel(`${two}Pixel 7`, [jose])).toBe('Pixel 7 (Jos\u00e9)')
  })
  it('the longest wins however it is written, and of two that are one the very same', () => {
    const inner = { path: 'Jos\u00e9/x/', name: 'X' }, long = { path: `${'e\u0301'.repeat(9)}/`, name: 'E' }, deep = { path: `${'\u00e9'.repeat(9)}/x/`, name: 'Deep' }
    expect(personOf(`${two}x/a.jpg`, [inner, jose])).toBe(inner)
    expect(personOf(`${'\u00e9'.repeat(9)}/x/a.jpg`, [long, deep])).toBe(deep)
    const other = { path: two, name: 'Other' }
    expect(personOf(`${two}a.jpg`, [jose, other])).toBe(other)
    expect(personOf(`${one}a.jpg`, [other, jose])).toBe(jose)
  })
  it('follows a trip that was moved to a drive that writes it the other way', () => {
    const before = [item('a.jpg'), item(`${one}b.jpg`), item(`${one}c.jpg`)], b = bookOf(before, { folders: [jose], cameraOffsetsMin: { [`${one}Pixel 7`]: 60 } })
    const now = [before[0], at(before[1], `${two}b.jpg`), at(before[2], `${two}c.jpg`)], linked = relink(b, now)
    const moved = moveNames(linked.book, linked.relinked, now)
    expect(moved.lost).toEqual([])
    expect(daysIn(moved.book, now)).toEqual(['2024-11-05', '2024-11-06', '2024-11-06'])
  })
  it('and one that was renamed after that', () => {
    const before = [item('a.jpg'), item(`${two}DCIM/b.jpg`), item(`${two}DCIM/c.jpg`)], b = bookOf(before, { folders: [jose], cameraOffsetsMin: { [`${one}Pixel 7`]: 60 } })
    const now = [before[0], at(before[1], 'Phone/DCIM/b.jpg'), at(before[2], 'Phone/DCIM/c.jpg')], linked = relink(b, now)
    const { book } = moveNames(linked.book, linked.relinked, now)
    expect([book.folders, book.cameraOffsetsMin]).toEqual([[{ path: 'Phone/', name: 'Jos\u00e9' }], { 'Phone/Pixel 7': 60 }])
  })
})
