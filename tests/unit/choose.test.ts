// Going through photos one by one: what is asked in which order, and what a decision is.
import { describe, expect, it } from 'vitest'
import { applyLook, lookOf } from '../../src/core/bookLook'
import {
  GROUP_MAX, alikeGroups, bestOf, decidePhotos, hasUnsure, howItStands, leaveOut, noteUnsure, passGoal, perDayOf, rePick, setGoal, stepsToGo, untracked,
} from '../../src/core/choose'
import { groupByDay, type MediaItem } from '../../src/core/media'
import { newBook, type Book, type PhotoRef } from '../../src/core/model'
import { CHOICE_LIMIT, History, setPicks } from '../../src/core/ops'
import { datedItems, setPhotoDays } from '../../src/core/photoDates'
import { hamming, pickerOf, pickPhotos, type Features } from '../../src/core/score'
import { bookKey, parseProject, relink, toJson, withPhotos } from '../../src/core/serialize'
import { withPeople } from '../../src/core/whose'

const p2 = (n: number) => String(n).padStart(2, '0')
/** `s` seconds into a day of November 2024. */
const at = (day: number, s: number) => `2024-11-${p2(day)}T${p2(8 + Math.floor(s / 3600))}:${p2(Math.floor(s / 60) % 60)}:${p2(s % 60)}`
const item = (id: string, takenAt: string | null, extra: Partial<MediaItem> = {}): MediaItem =>
  ({ id, relPath: id, size: 1, kind: 'jpg', takenAt, camera: 'c', orientation: 1, width: 4000, height: 3000, ...extra })
/** Hashes far from one another, but for the bits flipped. */
const hash = (i: number, flip = 0) => (BigInt.asUintN(64, BigInt(i + 1) * 0x9e3779b97f4a7c15n) ^ ((1n << BigInt(flip)) - 1n)).toString(16).padStart(16, '0')
const feat = (i: number, extra: Partial<Features> = {}, flip = 0): Features => ({ sharpness: 2000, meanLuma: 128, clipped: 0, isScreenshot: false, dhash: hash(i, flip), ...extra })
const bookOf = (items: MediaItem[], extra: Partial<Book> = {}): Book =>
  ({ ...newBook('T', 'A'), photos: items.map((i): PhotoRef => ({ id: i.id, relPath: i.relPath, size: i.size, takenAt: i.takenAt })), ...extra })

// Day 1: a, then a burst b1 b2 b3 (b2 the best), then a dark one; day 2: c, a screenshot, d; one without a date.
const items = [
  item('a.jpg', at(5, 0)), item('b1.jpg', at(5, 600)), item('b2.jpg', at(5, 603)), item('b3.jpg', at(5, 606)), item('dark.jpg', at(5, 900)),
  item('c.jpg', at(6, 0)), item('shot.jpg', at(6, 60)), item('d.jpg', at(6, 7200)), item('none.jpg', null),
]
const feats = new Map<string, Features>([
  ['a.jpg', feat(0)], ['b1.jpg', feat(1, { sharpness: 900 })], ['b2.jpg', feat(1, {}, 5)], ['b3.jpg', feat(1, { sharpness: 1000 }, 3)], ['dark.jpg', feat(2, { meanLuma: 20 })],
  ['c.jpg', feat(3)], ['shot.jpg', feat(4, { isScreenshot: true })], ['d.jpg', feat(5)], ['none.jpg', feat(6)],
])
const groupsOf = (b: Book, its = items, fs = feats) => alikeGroups(groupByDay(datedItems(its, b), b.cameraOffsetsMin), fs, b.cameraOffsetsMin)
const toGo = (b: Book, its = items, fs = feats) => stepsToGo(groupsOf(b, its, fs), b)
const ids = (steps: { ids: string[] }[]) => steps.map((s) => s.ids)
const decide = (d: Record<string, boolean>) => decidePhotos(new Map(Object.entries(d)))

describe('what is asked, in which order', () => {
  it('days in order and photos by time, alike ones together, poor ones after all days, undated ones not at all', () => {
    const { days, poor } = toGo(bookOf(items))
    expect(ids(days)).toEqual([['a.jpg'], ['b1.jpg', 'b2.jpg', 'b3.jpg'], ['c.jpg'], ['d.jpg']])
    expect(ids(poor)).toEqual([['dark.jpg'], ['shot.jpg']])
    expect(days.map((s) => [s.day, s.date])).toEqual([[1, '2024-11-05'], [1, '2024-11-05'], [2, '2024-11-06'], [2, '2024-11-06']])
  })
  it('what is decided is asked no more, and the rest of its group stays together', () => {
    const b = decide({ 'a.jpg': true, 'b2.jpg': true, 'shot.jpg': false })(bookOf(items))
    const { days, poor } = toGo(b)
    expect(ids(days)).toEqual([['b1.jpg', 'b3.jpg'], ['c.jpg'], ['d.jpg']])
    expect(ids(poor)).toEqual([['dark.jpg']])
  })
  it('a poor photo that is in the book is asked with its day', () => {
    const { days, poor } = toGo(bookOf(items, { picks: ['dark.jpg'] }))
    expect(ids(days)[2]).toEqual(['dark.jpg'])
    expect(ids(poor)).toEqual([['shot.jpg']])
  })
  it('a photo that could not be read is asked by itself, with its day', () => {
    const some = new Map(feats); some.delete('c.jpg')
    expect(ids(toGo(bookOf(items), items, some).days)).toEqual([['a.jpg'], ['b1.jpg', 'b2.jpg', 'b3.jpg'], ['c.jpg'], ['d.jpg']])
  })
  it('a long burst comes in even parts of at most nine, none of one photo', () => {
    const many = Array.from({ length: 20 }, (_, i) => item(`m${p2(i)}.jpg`, at(5, i)))
    const fs = new Map(many.map((i) => [i.id, feat(1)]))
    const sizes = ids(toGo(bookOf(many), many, fs).days).map((g) => g.length)
    expect(sizes).toEqual([7, 6, 7])
    expect(Math.max(...sizes)).toBeLessThanOrEqual(GROUP_MAX)
    const ten = many.slice(0, 10)
    expect(ids(toGo(bookOf(ten), ten, fs).days).map((g) => g.length)).toEqual([5, 5])
  })
  it('does not chain from one picture to quite another', () => {
    // Each is near the one before, the last far from the first.
    const drift = Array.from({ length: 7 }, (_, i) => item(`x${i}.jpg`, at(5, i * 4)))
    const fs = new Map(drift.map((i, k) => [i.id, feat(1, {}, k * 5)]))
    const groups = ids(toGo(bookOf(drift), drift, fs).days)
    expect(groups.length).toBeGreaterThan(1)
    expect(groups.flat()).toEqual(drift.map((i) => i.id))
    for (const g of groups) expect(hamming(fs.get(g[0])!.dhash, fs.get(g.at(-1)!)!.dhash)).toBeLessThanOrEqual(12)
  })
  it('alike photos of different days are not one step', () => {
    const two = [item('x.jpg', at(5, 0)), item('y.jpg', at(6, 0))], fs = new Map(two.map((i) => [i.id, feat(1)]))
    expect(ids(toGo(bookOf(two), two, fs).days)).toEqual([['x.jpg'], ['y.jpg']])
  })
  it('the best of a group is the app\'s, and what is picked already goes before it', () => {
    const b = bookOf(items)
    expect(bestOf(['b1.jpg', 'b2.jpg', 'b3.jpg'], feats, b)).toEqual(['b2.jpg'])
    expect(bestOf(['b1.jpg', 'b2.jpg', 'b3.jpg'], feats, { ...b, picks: ['b1.jpg', 'b3.jpg'] })).toEqual(['b1.jpg', 'b3.jpg'])
    expect(bestOf(['q', 'r'], feats, b)).toEqual(['q'])
  })
  it('the skipped ones can be gone through again', () => {
    const b = decide({ 'a.jpg': true, 'b1.jpg': false, 'b2.jpg': false, 'b3.jpg': true, 'dark.jpg': false, 'c.jpg': false })(bookOf(items))
    const { days, poor } = stepsToGo(groupsOf(b), b, 'skipped')
    expect(ids([...days, ...poor])).toEqual([['b1.jpg', 'b2.jpg'], ['c.jpg'], ['dark.jpg']])
  })
})

describe('a decision', () => {
  it('sets the pick and is noted, and nothing else changes', () => {
    const b = bookOf(items, { picks: ['c.jpg', 'gone.jpg'] })
    const next = decide({ 'a.jpg': true, 'c.jpg': false })(b)
    expect(next.picks).toEqual(['gone.jpg', 'a.jpg'])
    expect(next.photos.filter((p) => p.decided).map((p) => p.id)).toEqual(['a.jpg', 'c.jpg'])
    expect(next.photos[1]).toBe(b.photos[1])
    expect(next.pages).toBe(b.pages)
    expect(decide({ 'a.jpg': true, 'c.jpg': false })(next)).toBe(next)
  })
  it('counts what the person kept, not what the app picked', () => {
    const b = decide({ 'a.jpg': true, 'c.jpg': false })(bookOf(items, { picks: ['d.jpg', 'b2.jpg'] }))
    const s = howItStands(groupByDay(items, {}), b)
    expect(s).toMatchObject({ kept: 1, left: 6, skipped: 1, days: 2, undated: 1 })
    expect(s.keptOn.get('2024-11-05')).toBe(1)
    expect(s.others).toEqual({ app: ['b2.jpg', 'd.jpg'], days: [1, 2], byHand: 0 })
  })
  it('leaving the app\'s other picks out is no decision on them', () => {
    const b = decide({ 'a.jpg': true })(bookOf(items, { picks: ['d.jpg', 'b2.jpg'] }))
    const next = leaveOut(['d.jpg', 'b2.jpg'])(b)
    expect(next.picks).toEqual(['a.jpg'])
    expect(next.photos).toBe(b.photos)
  })
  it('a photo given a day later is new to go through, but not one of the app\'s picks', () => {
    const b = setPhotoDays(new Map([['none.jpg', '2024-11-06']]))(bookOf(items))
    const { days } = stepsToGo(groupsOf(b), b)
    expect(ids(days)).toContainEqual(['none.jpg'])
    expect(howItStands(groupByDay(datedItems(items, b), {}), b).others).toEqual({ app: [], days: [], byHand: 1 })
    // Skipped, then its date taken away and set again: asked again.
    const skipped = decide({ 'none.jpg': false })(b)
    const back = setPhotoDays(new Map([['none.jpg', '2024-11-05']]))(setPhotoDays(new Map([['none.jpg', null]]))(skipped))
    expect(back.photos.find((p) => p.id === 'none.jpg')).not.toHaveProperty('decided')
    // Kept, and only moved to another day: still kept.
    const moved = setPhotoDays(new Map([['none.jpg', '2024-11-05']]))(decide({ 'none.jpg': true })(b))
    expect(moved.photos.find((p) => p.id === 'none.jpg')?.decided).toBe(true)
  })
})

describe('a skipped photo that loses its day', () => {
  // Its name's date is only a guess outside the trip's days, and counts while the photo is picked.
  const far = [...items, item('IMG-20250101-WA0001.jpg', null)], id = 'IMG-20250101-WA0001.jpg'
  const fs = new Map([...feats, [id, feat(9)]])
  const daysOf = (b: Book) => groupByDay(datedItems(far, b), {})
  it('is still skipped, not one that was never shown, and is met on looking again', () => {
    const before = bookOf(far, { picks: [id] })
    expect(howItStands(daysOf(before), before)).toMatchObject({ skipped: 0, left: 9, undated: 1 })
    const b = decide({ [id]: false })(before)
    expect(daysOf(b).at(-1)!.items.map((i) => i.id)).toContain(id)
    expect(howItStands(daysOf(b), b)).toMatchObject({ skipped: 1, left: 8, undated: 1 })
    const again = stepsToGo(alikeGroups(daysOf(b), fs, {}), b, 'skipped')
    expect(ids([...again.days, ...again.poor])).toEqual([[id]])
    // Those without a day that nobody decided on are asked neither now nor then.
    expect(ids([...toGo(b, far, fs).days, ...toGo(b, far, fs).poor]).flat()).not.toEqual(expect.arrayContaining(['none.jpg']))
  })
  it('also when its day was taken away by hand', () => {
    const b = setPhotoDays(new Map([['none.jpg', null]]))(decide({ 'none.jpg': false })(setPhotoDays(new Map([['none.jpg', '2024-11-06']]))(bookOf(items))))
    expect(howItStands(groupByDay(datedItems(items, b), {}), b)).toMatchObject({ skipped: 1, undated: 0 })
    expect(ids(stepsToGo(groupsOf(b), b, 'skipped').days)).toEqual([['none.jpg']])
  })
  it('counts as kept when it is kept after all, and still has no day', () => {
    const lost = setPhotoDays(new Map([['none.jpg', null]]))(decide({ 'none.jpg': false, 'a.jpg': true })(setPhotoDays(new Map([['none.jpg', '2024-11-06']]))(bookOf(items))))
    const stands = (b: Book) => howItStands(groupByDay(datedItems(items, b), {}), b)
    expect(stands(lost)).toMatchObject({ kept: 1, skipped: 1, undated: 0 })
    const b = decide({ 'none.jpg': true })(lost)
    expect(stands(b)).toMatchObject({ kept: 2, skipped: 0, undated: 1 })
    expect(stands(b).keptOn.get('2024-11-05')).toBe(1)
    // Put on a day again it is counted once, there.
    const back = setPhotoDays(new Map([['none.jpg', '2024-11-05']]))(b)
    expect(stands(back)).toMatchObject({ kept: 2, undated: 0 })
    expect(stands(back).keptOn.get('2024-11-05')).toBe(2)
  })
})

describe('the goal', () => {
  it('is a whole number from 10 to 500, and is gone on from once', () => {
    const b = bookOf(items)
    expect(setGoal(60)(b).choosing).toEqual({ goal: 60 })
    expect(setGoal(3)(b).choosing).toEqual({ goal: 10 })
    expect(setGoal(9000)(b).choosing).toEqual({ goal: 500 })
    const passed = passGoal(setGoal(60)(b))
    expect(passed.choosing).toEqual({ goal: 60, passed: 60 })
    expect(passGoal(passed)).toBe(passed)
    expect(setGoal(60)(passed)).toBe(passed)
    expect(setGoal(70)(passed).choosing).toEqual({ goal: 70, passed: 60 })
    expect(passGoal(b)).toBe(b)
  })
})

describe('the slider', () => {
  // Two days of 16 unlike photos: the app picks four of each.
  const trip = Array.from({ length: 32 }, (_, i) => item(`p${p2(i)}.jpg`, at(5 + Math.floor(i / 16), (i % 16) * 1800)))
  const fs = new Map(trip.map((i, k) => [i.id, feat(k, { sharpness: 1000 + ((k * 37) % 50) * 40 })]))
  it('picks as ever while nothing is decided', () => {
    for (const n of [2, 3, 8, 15]) expect(rePick(trip, fs, n)(bookOf(trip, { picks: ['p00.jpg'] })).picks).toEqual(pickPhotos(trip, fs, {}, n))
  })
  it('never undoes a decision, and fills the day around the kept ones', () => {
    const auto = rePick(trip, fs, 8)(bookOf(trip)), first = auto.picks[0], other = trip.find((i) => !auto.picks.includes(i.id))!.id
    const b = decide({ [first]: false, [other]: true })(auto)
    for (const n of [2, 5, 15, 2, 8]) {
      const next = rePick(trip, fs, n)(b)
      expect(next.picks).toContain(other)
      expect(next.picks).not.toContain(first)
      expect(new Set(next.picks).size).toBe(next.picks.length)
      expect(next.photos).toBe(b.photos)
      // Day 1 is as full as it would be without decisions.
      expect(next.picks.filter((id) => id < 'p16.jpg')).toHaveLength(pickPhotos(trip, fs, {}, n).filter((id) => id < 'p16.jpg').length)
    }
  })
  it('leaves more kept on a day than it would pick, and adds none like them', () => {
    const day = trip.slice(0, 16), b = decide(Object.fromEntries(day.slice(0, 7).map((i) => [i.id, true])))(bookOf(trip))
    const next = rePick(trip, fs, 2)(b)
    expect(next.picks.filter((id) => id < 'p16.jpg')).toEqual(day.slice(0, 7).map((i) => i.id))
    const burst = decide({ 'b1.jpg': true })(bookOf(items))
    expect(rePick(items, feats, 15)(burst).picks.filter((id) => id.startsWith('b'))).toEqual(['b1.jpg'])
  })
  it('a photo put on a day by hand, or kept and without one, stays', () => {
    const b = decide({ 'shot.jpg': true })(setPhotoDays(new Map([['none.jpg', '2024-11-06']]))(bookOf(items)))
    for (const n of [2, 15]) expect(rePick(datedItems(items, b), feats, n)(b).picks).toEqual(expect.arrayContaining(['none.jpg', 'shot.jpg']))
    const lost = decide({ 'none.jpg': true })(bookOf(items))
    expect(rePick(items, feats, 8)(lost).picks).toContain('none.jpg')
  })
  it('can keep the picks that may be the person\'s and only add to them', () => {
    const b = noteUnsure(bookOf(trip, { picks: ['p03.jpg', 'p04.jpg', 'p05.jpg'] }))
    const next = rePick(trip, fs, 4, { keepUnsure: true })(b), first = next.picks.filter((id) => id < 'p16.jpg')
    expect(first).toEqual(expect.arrayContaining(b.picks))
    expect([first.length, next.picks.length]).toEqual([4, 8])
    expect(next.photos).toEqual(b.photos)
    expect(rePick(trip.slice(0, 16), fs, 3, { keepUnsure: true })(b).picks).toEqual(b.picks)
    // What it added is its own: better photos take its place, never theirs.
    const better = new Map(fs), added = first.find((id) => !b.picks.includes(id))!, best = trip.slice(0, 16).find((i) => !first.includes(i.id))!.id
    better.set(best, { ...fs.get(best)!, sharpness: 90_000 })
    better.set(added, { ...fs.get(added)!, sharpness: 200 })
    const again = rePick(trip, better, 4, { keepUnsure: true })(next).picks
    expect(again).toEqual(expect.arrayContaining([...b.picks, best]))
    expect(again).not.toContain(added)
  })
  it('replaces them when the slider is moved, and they are noted no more', () => {
    const b = noteUnsure(bookOf(trip, { picks: ['p03.jpg', 'p04.jpg', 'p05.jpg'] })), next = rePick(trip, fs, 4)(b)
    expect(hasUnsure(b)).toBe(true)
    expect(next).toEqual(rePick(trip, fs, 4)(bookOf(trip, { picks: b.picks })))
  })
  it('notes only picks nothing is known of, and a decision takes the place of the note', () => {
    const b = decide({ 'p03.jpg': true })(bookOf(trip, { picks: ['p03.jpg', 'p04.jpg', 'p05.jpg'] })), noted = noteUnsure(b)
    expect(noted.photos.filter((p) => p.unsure).map((p) => p.id)).toEqual(['p04.jpg', 'p05.jpg'])
    expect(noteUnsure(noted)).toBe(noted)
    const done = decide({ 'p04.jpg': false, 'p05.jpg': true })(noted)
    expect([hasUnsure(done), done.photos.some((p) => 'unsure' in p)]).toEqual([false, false])
    expect(hasUnsure(leaveOut(['p04.jpg', 'p05.jpg'])(noted))).toBe(false)
  })
  it('knows a book whose picks are neither the app\'s nor noted as the person\'s', () => {
    const auto = rePick(trip, fs, 8)(bookOf(trip))
    expect(untracked(trip, fs, 8, auto)).toBe(false)
    expect(untracked(trip, fs, 8, setPicks([])(auto))).toBe(false)
    expect(untracked(trip, fs, 8, setPicks([...auto.picks.slice(1), trip.find((i) => !auto.picks.includes(i.id))!.id])(auto))).toBe(true)
    expect(untracked(trip, fs, 8, decide({ [auto.picks[0]]: false })(auto))).toBe(false)
  })
})

describe('where the slider was', () => {
  // Days of 40 unlike photos, so that each number from 2 to 10 picks as many.
  const trip = Array.from({ length: 120 }, (_, i) => item(`p${String(i).padStart(3, '0')}.jpg`, at(5 + Math.floor(i / 40), (i % 40) * 600)))
  const fs = new Map(trip.map((i, k) => [i.id, feat(k, { sharpness: 1000 + ((k * 37) % 50) * 40 })]))
  const told = (b: Book, guess: number) => perDayOf(trip, fs, b, guess, [2, 15])
  const some = (b: Book, day: number, n: number, keep: boolean) => decide(Object.fromEntries(trip.slice(day * 40, day * 40 + n).map((i) => [i.id, keep])))(b)
  it('is told by what is left of the app\'s own picks, however many were decided on each day', () => {
    for (const n of [3, 6, 8]) {
      let b = rePick(trip, fs, n)(bookOf(trip))
      for (const d of [0, 1, 2]) b = some(b, d, 12, d !== 1)
      expect(told(b, 5)).toBe(n)
      expect(told(rePick(trip, fs, n)(b), 5)).toBe(n)
    }
  })
  it('is what it would be taken for when nothing tells', () => {
    const b = bookOf(trip, { picks: ['p000.jpg'] })
    expect(told(b, 7)).toBe(7) // nothing decided: as ever
    expect(told(decide({ 'p000.jpg': true })(b), 7)).toBe(7) // none of the app's
  })
  it('picks that may be the person\'s are not taken for the app\'s', () => {
    const b = noteUnsure(bookOf(trip, { picks: [0, 1, 2].flatMap((d) => trip.slice(d * 40, d * 40 + 4).map((i) => i.id)) }))
    for (const n of [5, 6, 8]) expect(told(decide({ 'p020.jpg': true })(rePick(trip, fs, n, { keepUnsure: true })(b)), 3)).toBe(n)
  })
  // Picks the app made at `n` a day, one of them changed by hand in a version that didn't note it.
  const changed = (n: number) => {
    const b = rePick(trip, fs, n)(bookOf(trip))
    return noteUnsure({ ...b, picks: [...b.picks.slice(1), trip.find((i) => !b.picks.includes(i.id))!.id] })
  }
  const keepOnEach = (b: Book, n: number) => decide(Object.fromEntries([0, 1, 2].flatMap((d) => trip.slice(d * 40, d * 40 + 40).filter((i) => b.picks.includes(i.id)).slice(0, n).map((i) => [i.id, true]))))(b)
  it('is told by picks that may be the person\'s where there are no others, however many were kept on each day', () => {
    for (const n of [4, 6, 8]) for (let kept = 1; kept < n; kept++) expect(told(keepOnEach(changed(n), kept), Math.max(2, n - kept))).toBe(n)
  })
  it('and also where the app\'s own fit any number, as one on a day with a single photo', () => {
    const more = [...trip, item('new.jpg', at(9, 0))], feats = new Map([...fs, ['new.jpg', feat(500)]])
    for (const kept of [1, 2, 3]) {
      const old = changed(4), b = keepOnEach({ ...old, photos: [...old.photos, ...bookOf(more.slice(-1)).photos] }, kept)
      const next = rePick(more, feats, 4, { keepUnsure: true })(b)
      expect(next.picks).toContain('new.jpg')
      expect(perDayOf(more, feats, next, Math.max(2, 4 - kept), [2, 15])).toBe(4)
    }
  })
  it('a book with decisions or a goal is not taken for one from before', () => {
    const b = bookOf(trip, { picks: ['p001.jpg', 'p002.jpg'] })
    expect(untracked(trip, fs, 8, b)).toBe(true)
    expect(untracked(trip, fs, 8, setGoal(60)(b))).toBe(false)
    expect(untracked(trip, fs, 8, decide({ 'p050.jpg': false })(b))).toBe(false)
  })
})

describe('with photos of several people', () => {
  // Two days of 40; the first half hour of each has two soft ones of Ravi's, which are picked only to be fair.
  const isRavi = (k: number) => k % 40 === 1 || k % 40 === 2
  const trip = Array.from({ length: 80 }, (_, k) => item(`p${p2(k)}.jpg`, at(5 + Math.floor(k / 40), (k % 40) * 600), isRavi(k) ? { from: 'Ravi/' } : {}))
  const fs = new Map(trip.map((i, k) => [i.id, feat(k, { sharpness: isRavi(k) ? 300 + k : 1000 + ((k * 37) % 50) * 40 })]))
  const fair = (n: number) => pickerOf(trip, fs, {})(n), plain = (n: number) => pickerOf(trip, fs, {})(n, () => '')
  it('picks one of each on each day', () => {
    const his = (picks: string[]) => picks.filter((id) => trip.find((i) => i.id === id)!.from).length
    for (const n of [3, 6, 8]) { expect(his(plain(n))).toBe(0); expect(his(fair(n))).toBe(2); expect(fair(n)).toHaveLength(plain(n).length) }
    expect(rePick(trip, fs, 6)(bookOf(trip)).picks).toEqual(fair(6))
  })
  it('knows the app\'s picks from before a folder was named and from after', () => {
    for (const picks of [fair(8), plain(8)]) {
      expect(untracked(trip, fs, 8, bookOf(trip, { picks }))).toBe(false)
      expect(untracked(trip, fs, 8, bookOf(trip, { picks: [...picks.slice(1), trip.find((i) => !picks.includes(i.id) && !i.from)!.id] }))).toBe(true)
    }
  })
  it('finds how many a day from either', () => {
    for (const of of [fair, plain]) for (const n of [3, 6, 8]) {
      const picks = of(n), b = decide({ [picks[0]]: true, [picks.at(-1)!]: false })(bookOf(trip, { picks }))
      expect(perDayOf(trip, fs, b, 5, [2, 15])).toBe(n)
    }
  })
  it('knows them also from when only the first of several was named, also of one folder in another', () => {
    const names = [{ path: 'Ravi/', name: 'Ravi' }, { path: 'Ravi/Meera/', name: 'Meera' }, { path: 'Zoe/', name: 'Zoe' }]
    // In the first hours of each day, where the owner has sharper ones: two of Ravi's, two of Meera's and two of Zoe's.
    const dir = (k: number) => ({ 1: 'Ravi/', 2: 'Ravi/', 5: 'Ravi/Meera/', 6: 'Ravi/Meera/', 9: 'Zoe/', 10: 'Zoe/' })[k % 40] ?? ''
    const raw = Array.from({ length: 80 }, (_, k) => item(`${dir(k)}p${p2(k)}.jpg`, at(5 + Math.floor(k / 40), (k % 40) * 600)))
    const feats = new Map(raw.map((i, k) => [i.id, feat(k, { sharpness: dir(k) ? 300 + k : 1000 + ((k * 37) % 50) * 40 })]))
    const today = withPeople(raw, names), seen = new Set<string>()
    for (let k = 0; k <= names.length; k++) for (const n of [6, 8]) {
      const b = { ...rePick(withPeople(raw, names.slice(0, k)), feats, n)(bookOf(raw)), folders: names }
      if (n === 8) seen.add(b.picks.join())
      expect(untracked(today, feats, n, b)).toBe(false)
      const other = raw.find((i, j) => !b.picks.includes(i.id) && !dir(j))!.id
      expect(untracked(today, feats, n, { ...b, picks: [...b.picks.slice(1), other] })).toBe(true)
      expect(perDayOf(today, feats, decide({ [b.picks[0]]: true, [b.picks.at(-1)!]: false })(b), 5, [2, 15])).toBe(n)
    }
    expect(seen.size).toBe(4)
  })
})

describe('kept with the book', () => {
  const b = passGoal(setGoal(60)(decide({ 'a.jpg': true, 'c.jpg': false })(bookOf(items))))
  it('saved, opened, and the same after a renamed file', () => {
    expect(parseProject(toJson(b)).book).toEqual(b)
    const renamed = items.map((i) => (i.id === 'a.jpg' ? { ...i, id: 'new/a.jpg', relPath: 'new/a.jpg' } : i))
    const r = relink(b, renamed).book
    expect(r.photos[0]).toMatchObject({ id: 'new/a.jpg', decided: true })
    expect(r.picks).toEqual(['new/a.jpg'])
    expect(r.choosing).toEqual(b.choosing)
    const unsure = noteUnsure(bookOf(items, { picks: ['a.jpg'] }))
    expect(parseProject(toJson(unsure)).book).toEqual(unsure)
    expect(relink(unsure, renamed).book.photos[0]).toMatchObject({ id: 'new/a.jpg', unsure: true })
    // A file that was replaced, and one added.
    const grown = withPhotos(b, [{ ...items[0], size: 7 }, ...items.slice(1), item('z.jpg', at(7, 0))])
    expect(grown.photos[0]).toMatchObject({ size: 7, decided: true })
    expect(grown.photos.at(-1)).not.toHaveProperty('decided')
  })
  it('anything unusable is dropped, and the book opens', () => {
    const raw = JSON.parse(toJson(b))
    const read = (choosing: unknown, decided: unknown) => parseProject(JSON.stringify({ ...raw, choosing, photos: raw.photos.map((p: object) => ({ ...p, decided, unsure: decided })) })).book
    for (const bad of [null, 5, 'x', [], {}, { goal: 'x' }, { goal: 1.5 }, { goal: 9 }, { goal: 501 }]) expect(read(bad, 'yes')).not.toHaveProperty('choosing')
    expect(read({ goal: 60, passed: 'x', more: 1 }, true).choosing).toEqual({ goal: 60 })
    expect(read({ goal: 60 }, 'yes').photos.some((p) => 'decided' in p || 'unsure' in p)).toBe(false)
  })
  it('a book without any of it is written as before', () => {
    expect(bookKey(bookOf(items))).not.toMatch(/choosing|decided|unsure/)
  })
  it('a look brings none of it, and takes none away', () => {
    const next = applyLook(lookOf(setGoal(99)(bookOf(items))), { pageSize: true })(b)
    expect(next.choosing).toEqual(b.choosing)
    expect(next.photos).toEqual(b.photos)
  })
})

describe('history', () => {
  const many = Array.from({ length: 700 }, (_, i) => item(`p${i}.jpg`, at(5, i)))
  const title = (t: string) => (b: Book) => ({ ...b, title: t })
  it('hundreds of decisions never push out what was done on the pages', () => {
    const h = new History(bookOf(many))
    for (let i = 0; i < 50; i++) h.apply(title(`t${i}`))
    for (const i of many) h.apply(decidePhotos(new Map([[i.id, true]])), { choice: true })
    let steps = 0
    while (h.current.picks.length) { h.undo(); steps++ }
    expect(steps).toBeLessThanOrEqual(CHOICE_LIMIT)
    expect(h.current.title).toBe('t49')
    for (let i = 48; i >= 0; i--) { h.undo(); expect(h.current.title).toBe(`t${i}`) }
    h.undo()
    expect(h.canUndo).toBe(false)
    while (h.redo()) { /* all of it again */ }
    expect(h.current.picks).toHaveLength(700)
  })
  it('the latest are undone one by one', () => {
    const h = new History(bookOf(many))
    for (const i of many) h.apply(decidePhotos(new Map([[i.id, true]])), { choice: true })
    for (let n = 699; n > 700 - CHOICE_LIMIT; n--) { h.undo(); expect(h.current.picks).toHaveLength(n) }
  })
  it('edits among decisions keep their own 200 steps, and the whole stays bounded', () => {
    const h = new History(bookOf(many))
    for (let i = 0; i < 300; i++) { h.apply(title(`t${i}`)); h.apply(decidePhotos(new Map([[many[i].id, true]])), { choice: true }) }
    let steps = 0
    while (h.undo()) steps++
    expect(h.current.title).toBe('t99')
    expect(steps).toBeLessThanOrEqual(2 * CHOICE_LIMIT + 200)
  })
  it('tells how many of a visit\'s own steps can be undone one by one, edits among the choices before it or not', () => {
    const h = new History(bookOf(many)), visit = {}, one = (i: number) => decidePhotos(new Map([[many[i].id, true]]))
    for (let i = 0; i < 60; i++) { h.apply(title(`t${i}`)); h.apply(one(i), { choice: true }) }
    expect(h.undoable(visit)).toBe(0)
    for (let i = 60; i < 270; i++) h.apply(one(i), { choice: true, visit })
    const n = h.undoable(visit)
    expect(n).toBeGreaterThan(100)
    for (let k = 1; k <= n; k++) { h.undo(); expect(h.current.picks).toHaveLength(270 - k) }
    expect(h.undoable(visit)).toBe(0)
    expect(h.current.title).toBe('t59')
    h.apply(one(400), { choice: true, visit }); h.apply(title('x'))
    expect(h.undoable(visit)).toBe(0) // an edit on top
  })
  it('a step made of two visits belongs to neither', () => {
    const h = new History(bookOf(many)), first = {}, second = {}
    for (let i = 0; i < 100; i++) h.apply(decidePhotos(new Map([[many[i].id, true]])), { choice: true, visit: first })
    for (let i = 100; i < 700; i++) {
      h.apply(decidePhotos(new Map([[many[i].id, true]])), { choice: true, visit: second })
      expect(h.undoable(second)).toBe(Math.min(i - 99, CHOICE_LIMIT - 1))
    }
  })
})

describe("the slider's number after someone's photos were added", () => {
  const some = (pre: string, day: number, n: number, sharp: (i: number) => number, base: number) => Array.from({ length: n }, (_, i) => {
    const id = `${pre}d${day}_${p2(i)}.jpg`
    return { it: item(id, at(day, i * 900 + (pre ? 400 : 0))), f: feat(base + day * 100 + i, { sharpness: sharp(i) }) }
  })
  const mine = [5, 6, 7].flatMap((d) => some('', d, 40, (i) => 400 + ((i * 37) % 40) * 45, 0))
  // As good as the others on the same days, and three on a day that had none.
  const his = [...[5, 6, 7].flatMap((d) => some('Ravi/', d, 40, (i) => 420 + ((i * 23) % 40) * 45, 5000)), ...some('Ravi/', 8, 3, () => 2000, 5000)]
  const its = mine.map((x) => x.it), fs = new Map([...mine, ...his].map((x) => [x.it.id, x.f] as const))
  const folders = [{ path: 'Ravi/', name: 'Ravi' }], all = withPeople([...its, ...his.map((x) => x.it)], folders)
  const auto = rePick(its, fs, 8)(bookOf(its))
  const old = noteUnsure({ ...auto, picks: [...auto.picks.slice(1), its.find((i) => !auto.picks.includes(i.id))!.id] })
  const added = (b: Book): Book => ({ ...b, folders, photos: [...b.photos, ...bookOf(his.map((x) => x.it)).photos] })
  const number = (b: Book, guess: number) => perDayOf(all, fs, b, guess, [2, 15])

  for (const [name, start] of [['an old book', old], ['a new book', auto]] as const) {
    const one = added(decide({ [start.picks[3]]: true })(start))
    it(`${name}: where it was, before the best are picked again and after`, () => {
      for (const guess of [5, 8, 11]) {
        expect(number(one, guess)).toBe(8)
        expect(number(rePick(all, fs, 8, { keepUnsure: true })(one), guess)).toBe(8)
      }
    })
    it(`${name}: also when some of the new photos were kept or skipped by hand`, () => {
      const kept = decide({ [his[3].it.id]: true, [his.at(-1)!.it.id]: true, [his[50].it.id]: false })(one)
      for (const guess of [5, 8, 11]) expect(number(kept, guess)).toBe(8)
    })
  }
})
