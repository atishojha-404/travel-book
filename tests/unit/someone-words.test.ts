// What is said about a friend's photos, and the hint about picks made by hand once such photos have come.
import { describe, expect, it } from 'vitest'
import { rePick } from '../../src/core/choose'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import type { Features } from '../../src/core/score'
import { withPhotos } from '../../src/core/serialize'
import { withPeople } from '../../src/core/whose'
import type { CopyResult } from '../../src/platform/copyPhotos'
import type { CopiedIn, Found, FriendPhoto } from '../../src/platform/friendFolder'
import { pickedByHand } from '../../src/ui/oldPicks'
import { copiedWords, foundWords, keptWords, leftWords, offerOf, wrongDays } from '../../src/ui/someoneWords'

const group = (n: number, bytes = n * 4_000_000) => ({ photos: Array.from({ length: n }, (_, i) => ({ relPath: `${i}.jpg` }) as FriendPhoto), bytes })
const found = (near: number, undated: number, far: number, more: Partial<Found> = {}): Found => ({
  photos: near + undated + far + (more.same ?? 0), same: 0, sameNear: 0, near: group(near), undated: group(undated), far: group(far),
  friendDays: ['2021-03-03', '2024-11-09'], tripDays: ['2024-11-04', '2024-11-09'], failures: [], videos: 0, zips: 0, ...more,
})
const labels = (f: Found, undated = false) => { const o = offerOf(f, undated); return [o.main?.label, o.all?.label, o.undated, o.size] }

describe('what a folder has', () => {
  it('says how many are from the days of the trip', () => {
    expect(foundWords('Ravi', found(120, 14, 1266))).toBe("Ravi's folder has 1,400 photos, from 3 Mar 2021 to 9 Nov 2024. 120 are from the days of your trip (4 to 9 Nov, and a day before and after). 14 have no date.")
    expect(foundWords('Ravi', found(1, 1, 0, { same: 1 }))).toContain('1 is in your trip already. 1 is from the days of your trip')
  })
  it('shows both ranges when none are', () => {
    const f = found(0, 0, 30)
    expect(foundWords('Ravi', f)).toBe("Ravi's folder has 30 photos, from 3 Mar 2021 to 9 Nov 2024. None are from the days of your trip, 4 Nov 2024 to 9 Nov 2024.")
    expect([wrongDays(f), wrongDays(found(1, 0, 3)), wrongDays(found(0, 3, 0))]).toEqual([true, false, false])
  })
  it('a camera is not doubted when photos of the trip\'s days came from it already', () => {
    expect([wrongDays(found(0, 0, 3, { same: 4, sameNear: 3 })), wrongDays(found(0, 0, 3, { same: 4 }))]).toEqual([false, true])
  })
  it('a trip without dates, and a folder without', () => {
    expect(foundWords('Ravi', found(5, 1, 0, { tripDays: null }))).toContain('No photo of your trip has a date, so all are offered. 1 has no date.')
    expect(foundWords('Ravi', found(0, 2, 0, { friendDays: null }))).toBe("Ravi's folder has 2 photos, none with a date.")
  })
  it('the days across months and years', () => {
    expect(foundWords('R', found(1, 0, 0, { tripDays: ['2024-10-28', '2024-11-09'] }))).toContain('(28 Oct to 9 Nov,')
    expect(foundWords('R', found(1, 0, 0, { tripDays: ['2024-12-28', '2025-01-02'] }))).toContain('(28 Dec 2024 to 2 Jan 2025,')
    expect(foundWords('R', found(1, 0, 0, { tripDays: ['2024-12-28', '2024-12-28'] }))).toContain('(28 Dec,')
  })
  it('names a few of what is left out', () => {
    const failures = Array.from({ length: 1000 }, (_, i) => ({ id: `${i}.jpg`, kind: 'jpg' as const, error: 'x' }))
    expect(leftWords(found(1, 0, 0, { failures, videos: 2, zips: 1 }))).toBe("1,000 can't be read and are left out: 0.jpg, 1.jpg, 2.jpg, 3.jpg, 4.jpg and 995 more. 2 videos are left out. It also has a zip file: photos in it are seen once it is unpacked.")
  })
  it('offers the days first, those without a date when wanted, and all', () => {
    expect(labels(found(120, 14, 1266))).toEqual(['Copy the 120', 'Copy all 1,400 (5.6 GB)', 14, '480 MB'])
    expect(labels(found(120, 14, 1266), true)).toEqual(['Copy the 134', 'Copy all 1,400 (5.6 GB)', 14, '536 MB'])
    expect(labels(found(120, 0, 0))).toEqual([undefined, 'Copy the 120', 0, '480 MB'])
    expect(labels(found(120, 14, 0))).toEqual(['Copy the 120', 'Copy all 134 (536 MB)', 14, '480 MB'])
    expect(labels(found(120, 14, 0), true)).toEqual([undefined, 'Copy all 134', 14, '536 MB'])
    expect(labels(found(0, 0, 30))).toEqual([undefined, 'Copy all 30', 0, '120 MB'])
    // Those of the trip's days are there already; else the camera may have been wrong, and all go first.
    expect(labels(found(0, 14, 1266, { same: 120, sameNear: 120 }))).toEqual(['Copy the 14 without a date', 'Copy all 1,280 (5.1 GB)', 0, '56 MB'])
    expect(labels(found(0, 14, 1266))).toEqual(['Copy the 14 without a date', 'Copy all 1,280 (5.1 GB)', 0, '5.1 GB'])
    expect(labels(found(0, 1, 1, { same: 1, sameNear: 1 }))).toEqual(['Copy the photo without a date', 'Copy all 2 (8 MB)', 0, '4 MB'])
    expect(labels(found(0, 2, 2, { tripDays: null }))).toEqual([undefined, 'Copy all 4', 0, '16 MB'])
    expect(labels(found(0, 14, 0))).toEqual([undefined, 'Copy all 14', 0, '56 MB'])
    expect(labels(found(3, 2, 0, { tripDays: null }))).toEqual([undefined, 'Copy all 5', 0, '20 MB'])
    expect(labels(found(1, 0, 0))).toEqual([undefined, 'Copy the photo', 0, '4 MB'])
  })
})

describe('what came of copying', () => {
  const r = (added: number, more: Partial<CopiedIn> = {}): CopiedIn => ({ added: Array.from({ length: added }, (_, i) => `Ravi/${i}.jpg`), same: 0, failed: [], full: false, cancelled: false, ...more })
  it('all went well', () => {
    expect(copiedWords('Ravi', r(120), { fresh: 120, same: 3 })).toEqual({ text: '120 photos from Ravi. 3 were there already. None are picked yet.', came: 120 })
  })
  it('stopped, full, and a stick pulled out', () => {
    expect(copiedWords('Ravi', r(40, { cancelled: true }), { fresh: 40 }).text).toBe('40 photos from Ravi before you stopped. To copy the rest, add the same folder again. None are picked yet.')
    expect(copiedWords('Ravi', r(1, { full: true }), { fresh: 1 }).text).toBe('1 photo from Ravi. Then there was no more room on the disk. To copy the rest, make room and add the same folder again. It is not picked yet.')
    const failed = Array.from({ length: 3000 }, (_, i) => ({ name: `${i}.jpg`, why: 'it could not be read' }))
    expect(copiedWords('Ravi', r(0, { failed }), { fresh: 0 }).text).toBe('No photos of Ravi were added. 3,000 could not be copied: 0.jpg (it could not be read), 1.jpg (it could not be read), 2.jpg (it could not be read), 3.jpg (it could not be read), 4.jpg (it could not be read) and 2,995 more. To copy the rest, add the same folder again.')
  })
  it('one that could not be checked, and is there', () => {
    const failed = [{ name: 'a.jpg', why: 'it could not be checked after copying' }]
    expect(copiedWords('Ravi', r(1, { failed }), { fresh: 2 })).toEqual({ text: '2 photos from Ravi. None are picked yet.', came: 2 })
    expect(copiedWords('Ravi', r(1, { failed }), { fresh: 1 }).text).toContain('1 could not be copied: a.jpg')
    expect(copiedWords('Ravi', r(1), { fresh: null }).text).toBe('1 photo from Ravi. Open the trip again to see them.')
  })
})

describe('what came into a trip kept in the browser', () => {
  const r = (n: number, over: Partial<CopyResult> = {}): CopyResult => ({ added: Array.from({ length: n }, (_, k) => `Ravi/${k}.jpg`), same: 0, videos: 0, notPhotos: 0, failed: [], full: [], cancelled: false, ...over })
  const say = (x: CopyResult, again: 'folder' | 'photos' = 'photos', same = 0) => keptWords('Ravi', x, { again, same }).text
  it('says how many, what was there, and what to do for the rest', () => {
    expect(say(r(2, { same: 1 }), 'folder', 3)).toBe('2 photos from Ravi. 4 were there already. None are picked yet.')
    expect(say(r(1, { cancelled: true }), 'folder')).toBe('1 photo from Ravi before you stopped. To add the rest, choose the same folder again. It is not picked yet.')
    expect(say(r(2, { full: ['c.jpg'] }))).toBe('2 photos from Ravi. There was no room for 1 more: c.jpg. To add the rest, make room and choose the same photos again. None are picked yet.')
    expect(say(r(0, { full: ['a.jpg'] }))).toBe('No photos of Ravi were added. There was no room for 1 photo: a.jpg. To add the rest, make room and choose the same photos again.')
    expect(say(r(0, { same: 2, told: ['x.jpg'], failed: [{ name: 'b.jpg', why: 'it is empty' }] }))).toBe('No photos of Ravi were added. 2 were there already. 1 of them now has its date or place from Google Photos. 1 could not be read: b.jpg (it is empty).')
  })
})

describe('the hint about picks made by hand', () => {
  const p2 = (n: number) => String(n).padStart(2, '0')
  const item = (id: string, k: number): MediaItem => ({ id, relPath: id, size: 1, kind: 'jpg', takenAt: `2024-11-${p2(5 + (k % 2))}T${p2(6 + (k % 14))}:${p2(k % 60)}:00`, camera: 'c', orientation: 1, width: 4000, height: 3000 })
  const own = Array.from({ length: 60 }, (_, k) => item(`IMG_${p2(k)}.jpg`, k)), ravi = Array.from({ length: 40 }, (_, k) => item(`Ravi/IMG_${p2(k)}.jpg`, k)), late = Array.from({ length: 30 }, (_, k) => item(`IMG_${p2(k)} (2).jpg`, k))
  // Later ones are better, so that the app would take them.
  const feats = new Map<string, Features>([...own, ...ravi, ...late].map((i, k) => [i.id, { sharpness: 500 + k * 30, meanLuma: 128, clipped: 0, isScreenshot: false, dhash: BigInt.asUintN(64, BigInt(k + 1) * 0x9e3779b97f4a7c15n).toString(16).padStart(16, '0') }]))
  const folders = [{ path: 'Ravi/', name: 'Ravi' }]
  const start: Book = rePick(own, feats, 6)(withPhotos(newBook('Goa', ''), own))
  it('does not come for photos added since, a friend\'s or others', () => {
    const b = { ...withPhotos(start, ravi), folders }
    expect(pickedByHand(withPeople([...own, ...ravi], folders), feats, 6, b)).toBe(false)
    expect(pickedByHand([...own, ...late], feats, 6, withPhotos(start, late))).toBe(false)
    expect(pickedByHand(withPeople([...own, ...ravi, ...late], folders), feats, 6, withPhotos(b, late))).toBe(false)
  })
  it('does not come for a clock that was corrected since', () => {
    const all = withPeople([...own, ...ravi].map((i) => ({ ...i, camera: 'c' })), folders)
    const b = rePick(all, feats, 6)({ ...withPhotos(newBook('Goa', ''), all), folders })
    expect(pickedByHand(all, feats, 6, { ...b, cameraOffsetsMin: { 'Ravi/c': 1440 } })).toBe(false)
    expect(pickedByHand(all, feats, 6, { ...b, cameraOffsetsMin: { c: 1440 } })).toBe(false)
  })
  it('comes when they were changed, with a friend\'s photos or without', () => {
    const by = { ...start, picks: [...start.picks.slice(1), own.find((i) => !start.picks.includes(i.id))!.id] }
    expect(pickedByHand(own, feats, 6, by)).toBe(true)
    expect(pickedByHand(withPeople([...own, ...ravi], folders), feats, 6, { ...withPhotos(by, ravi), folders })).toBe(true)
  })
})
