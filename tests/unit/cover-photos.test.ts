// The photos of the front and the back cover, slot by slot: what stays through every change, what the owner's own swaps
// and deletions mean, what a rebuild may choose again, and what is remembered of a photo no design shows.
import { describe, expect, it } from 'vitest'
import { fillBackCover } from '../../src/core/layout/backCover'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { photoBoxes, titlePlaces, type CoverSide } from '../../src/core/layout/coverLayout'
import {
  coverHeroId, coverPhotoIds, designProblem, setBackCollageCount, setBackColor, setBackDesign, setBackPattern, setBackPhoto, setCollageCount, setCoverColor,
  setCoverDesign, setCoverPattern, setCoverPhoto, setTitlePlace,
} from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { setLanguage } from '../../src/core/language'
import { newBook, type BackChoice, type Book, type Box, type CoverDesign, type Element, type Page } from '../../src/core/model'
import { History, removeElement, setPagePaper, setPhoto, setTrim, updateElement, type Op } from '../../src/core/ops'
import type { Features } from '../../src/core/score'
import { fromJson, LIMITS, toJson } from '../../src/core/serialize'
import { coverChoice, effectiveBack } from '../../src/core/styles'
import { PAGE_PRESETS } from '../../src/core/units'

type PhotoEl = Extract<Element, { type: 'photo' }>
type TextEl = Extract<Element, { type: 'text' }>

const ALL: CoverDesign[] = ['kraft', 'cloth', 'photo', 'illustrated', 'plain', 'split', 'framed', 'window', 'collage', 'pattern']
const items = (n: number): MediaItem[] => Array.from({ length: n }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 6)}T0${1 + (i % 6)}:00:00`,
  camera: 'cam', orientation: 1, width: i % 2 ? 3000 : 4000, height: i % 2 ? 4000 : 3000,
}))
const its = items(10)
function unbuilt(n = 10, patch: Partial<Book> = {}): Book {
  const photos = items(n)
  return { ...newBook('Goa 2024', 'Atish'), photos: photos.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: photos.map((i) => i.id), ...patch }
}
const built = (n = 10, patch: Partial<Book> = {}, f?: Map<string, Features>) => autoLayout(unbuilt(n, patch), items(n), f)

const COVERS = {
  front: {
    page: (b: Book): Page => b.pages.find((p) => p.kind === 'cover')!,
    to: (d: CoverDesign, list = its): Op => setCoverDesign(d, { items: list }),
    count: (n: 2 | 3 | 4, list = its) => setCollageCount(n, list), put: setCoverPhoto, saved: (b: Book): BackChoice => b.cover ?? {}, choice: coverChoice,
    color: setCoverColor, pattern: setCoverPattern,
  },
  back: {
    page: (b: Book): Page => b.pages.find((p) => p.kind === 'back')!,
    to: (d: CoverDesign, list = its): Op => setBackDesign(d, list),
    count: (n: 2 | 3 | 4, list = its) => setBackCollageCount(n, list), put: setBackPhoto, saved: (b: Book): BackChoice => b.backCover ?? {}, choice: effectiveBack,
    color: (hex: string) => setBackColor(hex, its), pattern: (p: 'dots' | 'stripes' | 'contours') => setBackPattern(p, its),
  },
} as const
const ROLES = ['cover-hero', 'cover-extra', 'back-hero']
const near = (a: Box, b: Box) => (['x', 'y', 'w', 'h'] as const).every((k) => Math.abs(a[k] - b[k]) < 1e-6)

describe.each(['front', 'back'] as const)('the photos of the %s', (side: CoverSide) => {
  const C = COVERS[side]
  const els = (b: Book) => C.page(b).elements.filter((e): e is PhotoEl => e.type === 'photo' && ROLES.includes(e.role ?? ''))
  /** What each cell of a collage of `n` shows; every photo must be in a cell of its own. */
  const cells = (b: Book, n: 2 | 3 | 4 = 3): (string | null)[] => {
    const { photos } = photoBoxes(b, { ...C.choice(b), photoCount: n }, side)
    const at = photos.map((box) => els(b).filter((e) => near(e.box, box)))
    expect(at.flat(), 'a photo outside the cells').toHaveLength(els(b).length)
    return at.map((list) => { expect(list.length).toBeLessThan(2); return list[0]?.photoId ?? null })
  }
  const swap = (b: Book, slot: number, id: string): Book => setPhoto(C.page(b).id, els(b)[slot].id, id)(b)
  const drop = (b: Book, slot: number): Book => removeElement(C.page(b).id, els(b)[slot].id)(b)
  const patch = (b: Book, slot: number, p: Partial<PhotoEl>): Book => updateElement(C.page(b).id, els(b)[slot].id, p)(b)
  const collage = () => C.to('collage')(built())
  const others = (b: Book) => its.map((i) => i.id).filter((id) => !coverPhotoIds(b, side).includes(id) && id !== coverHeroId(b))

  it('a design change and back, and a change of colour, keep every photo without the trip\'s photos at hand', () => {
    const b = collage(), was = cells(b)
    expect(cells(C.color('#ffffff')(b))).toEqual(was)
    for (const d of ALL.filter((x) => x !== 'collage')) expect(cells(C.to('collage', [])(C.to(d, [])(b))), d).toEqual(was)
  })

  it('a count change keeps what is shown and adds or trims at the end', () => {
    const b0 = collage(), b = swap(b0, 1, others(b0)[0]), was = cells(b)
    const four = C.count(4)(b), two = C.count(2)(b)
    expect(cells(four, 4).slice(0, 3)).toEqual(was)
    expect(new Set(cells(four, 4)).size).toBe(4)
    expect(cells(two, 2)).toEqual(was.slice(0, 2))
    expect(cells(C.count(3)(two))).toEqual(was)
    expect(cells(C.count(3, [])(four))).toEqual(was)
  })

  it('a photo swapped on the page stays in its slot through a rebuild and a page size change, three times over', () => {
    for (const slot of [0, 1, 2]) {
      const b = collage(), id = others(b)[0]
      let x = swap(b, slot, id)
      for (const preset of ['A4', 'A5-landscape', 'A4-landscape']) {
        x = autoLayout(setTrim({ w: PAGE_PRESETS[preset].w, h: PAGE_PRESETS[preset].h, preset })(x), its)
        expect(cells(x)[slot], `${slot} ${preset}`).toBe(id)
        expect(new Set(cells(x)).size).toBe(3)
        expect(C.saved(x).photoIds).toEqual([id])
      }
      expect(autoLayout(x, its).cover).toEqual(x.cover)
    }
    // All three at once, on a page of another shape.
    const b = collage(), [r, s, t] = others(b)
    const all = swap(swap(swap(b, 0, r), 1, s), 2, t)
    expect(cells(autoLayout(setTrim({ w: 297, h: 210, preset: 'A4-landscape' })(all), its))).toEqual([r, s, t])
  })

  it('an app-chosen photo is not a pick, before or after it is replaced', () => {
    const b = collage(), id = others(b)[0]
    expect(C.saved(b).photoIds).toBeUndefined()
    expect(C.saved(C.put(id, 1)(b)).photoIds).toEqual([id])
    // The owner's photo leaves the book: the app's stand-in for it is not a pick.
    const picked = C.put(id, 0)(b), left = its.filter((i) => i.id !== id)
    const re = autoLayout({ ...picked, photos: picked.photos.filter((p) => p.id !== id), picks: left.map((i) => i.id) }, left)
    expect(cells(re).every((x) => x && x !== id)).toBe(true)
    expect(C.saved(re).photoIds).toBeUndefined()
    const two = C.put(others(b)[1], 2)(picked)
    const re2 = autoLayout({ ...two, photos: two.photos.filter((p) => p.id !== id), picks: left.map((i) => i.id) }, left)
    expect(C.saved(re2).photoIds).toEqual([others(b)[1]])
    expect(cells(re2)[2]).toBe(others(b)[1])
  })

  it('a slot whose photo was deleted is filled in its own cell, by a pick or by the same count or design again', () => {
    for (const slot of [0, 1, 2]) {
      const b = collage(), was = cells(b), d = drop(b, slot), id = others(b)[0]
      const holed = was.map((x, i) => (i === slot ? null : x))
      expect(cells(d)).toEqual(holed)
      expect(cells(C.color('#ffffff')(d))).toEqual(holed)
      expect(cells(C.put(id, slot)(d))).toEqual(was.map((x, i) => (i === slot ? id : x)))
      const other = (slot + 1) % 3
      expect(cells(C.put(id, other)(d))).toEqual(holed.map((x, i) => (i === other ? id : x)))
      for (const op of [C.to('collage'), C.count(3), C.count(4)]) {
        const f = op(d), n = f === d ? 3 : (C.choice(f).photoCount ?? 3)
        const now = cells(f, n)
        expect(now.every(Boolean), `${slot}`).toBe(true)
        expect(new Set(now).size).toBe(n)
        was.forEach((x, i) => { if (i !== slot) expect(now[i]).toBe(x) })
        expect(op(f)).toBe(f)
      }
      const two = cells(C.count(2)(d), 2)
      for (const x of holed.filter(Boolean)) expect(two).toContain(x)
    }
  })

  it('a two-photo collage in a book that grew goes to three, and a pick for the third slot gets a cell', () => {
    const two = C.to('collage', items(2))(built(2)), was = coverPhotoIds(two, side)
    const grown: Book = { ...two, photos: unbuilt().photos, picks: unbuilt().picks }
    const three = C.count(3)(grown)
    expect(cells(three).slice(0, 2)).toEqual(was)
    expect(cells(three)[2]).toBeTruthy()
    expect(cells(C.put('p7', 2)(grown))).toEqual([...was, 'p7'])
    expect(cells(C.put('p7', 1)(grown), 2)).toEqual([was[0], 'p7'])
  })

  it('a photo shown twice stays so until the owner changes it', () => {
    const b = collage(), was = cells(b), twice = swap(b, 1, was[0]!)
    expect(cells(C.to('collage')(C.to('plain')(twice)))).toEqual([was[0], was[0], was[2]])
    expect(cells(C.count(4)(twice), 4).slice(0, 3)).toEqual([was[0], was[0], was[2]])
    expect(cells(C.put('p7', 1)(twice))).toEqual([was[0], 'p7', was[2]])
  })

  it('a photo picked again comes back as it looked, and one never seen starts whole', () => {
    const look = { crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 }, filter: 'bw' as const, brighten: true as const }
    const four = C.count(4)(collage())
    const id = cells(four, 4)[3]!
    const b = C.put(id, 2)(C.count(3)(patch(four, 3, look)))
    expect(els(b)[2]).toMatchObject({ photoId: id, ...look })
    expect(C.saved(b).photoLooks?.[id]).toBeUndefined()
    const fresh = els(C.put(others(b)[0], 1)(b))[1]
    expect(fresh.crop).toEqual({ x: 0, y: 0, w: 1, h: 1 })
    expect(fresh.brighten).toBeUndefined()
  })

  it('at most the latest 200 photo looks are kept, also after opening', () => {
    const n = 230
    let b: Book = { ...C.to('framed')(built()), photos: unbuilt(n).photos }
    for (let i = 0; i < n; i++) b = C.to('plain')(patch(C.to('framed')(C.put(`p${i}`)(b)), 0, { filter: 'bw' }))
    const looks = Object.keys(C.saved(b).photoLooks!)
    expect(looks).toHaveLength(LIMITS.photoLooks)
    expect(looks.at(-1)).toBe(`p${n - 1}`)
    expect(els(C.to('framed')(fromJson(toJson(b))))[0]).toMatchObject({ photoId: `p${n - 1}`, filter: 'bw' })
    const many = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, { crop: { x: 0, y: 0, w: 1, h: 1 }, filter: 'bw' }]))
    const o = JSON.parse(toJson(b))
    o[side === 'back' ? 'backCover' : 'cover'].photoLooks = many
    expect(Object.keys(C.saved(fromJson(JSON.stringify(o))).photoLooks!)).toEqual(Object.keys(many).slice(-LIMITS.photoLooks))
  })

  it('placedIds is saved and opened; a damaged list only stops the swaps from being known', () => {
    const b = collage(), id = others(b)[0]
    expect(C.saved(b).placedIds).toEqual(cells(b))
    expect(C.saved(fromJson(toJson(swap(b, 1, id)))).placedIds).toEqual(cells(b))
    expect(cells(autoLayout(fromJson(toJson(swap(b, 1, id))), its))[1]).toBe(id)
    for (const bad of ['p1', 7, [3], ['gone'], {}]) {
      const o = JSON.parse(toJson(b))
      o[side === 'back' ? 'backCover' : 'cover'].placedIds = bad
      const open = fromJson(JSON.stringify(o))
      expect(C.saved(open).placedIds).toBeUndefined()
      expect(cells(C.count(4)(open), 4).slice(0, 3)).toEqual(cells(b))
      expect(C.saved(autoLayout(open, its)).photoIds).toBeUndefined()
    }
  })

  // Every op in a random order, with a model of what each slot must show.
  it('any order of changes keeps every photo where the owner had it', () => {
    const rng = (s: number) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    const start = C.to('framed')(built())
    for (let seed = 0; seed < 150; seed++) {
      const r = rng(seed), pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)]
      const h = new History(start), log: string[] = []
      // want: what each slot shows or showed last; null when not seen yet. gone: slots whose photo the owner deleted.
      let want: (string | null)[] = [coverHeroId(start, side), null, null, null], gone = new Set<number>(), mine = new Set<string>()
      const ever = new Set<string>()
      let count: 2 | 3 | 4 = 3
      const put = (slot: number, id: string, onPage = false) => {
        const at = want.indexOf(id), old = want[slot]
        // A swap on the page is only known at the next change, so several in a row may leave another photo in a slot not shown.
        if (at >= 0) want[at] = onPage ? null : old
        want[slot] = id; gone.delete(slot)
        if (old !== null && !want.includes(old)) mine.delete(old)
        mine.add(id); ever.add(id)
      }
      for (let i = 0; i < 25; i++) {
        const b = h.current, d = C.choice(b).design, k = r(), before = { want: [...want], gone: new Set(gone), mine: new Set(mine), count }
        const shownIds = coverPhotoIds(b, side), free = its.map((x) => x.id).filter((id) => !shownIds.includes(id))
        let refill = false, rebuilt = false
        /** What the first cell shows once its photo is deleted and the design has one photo only: the next one still there. */
        const heroMoves = () => { if (gone.has(0)) { const at = [1, 2, 3].find((s) => s < count && !gone.has(s))!; [want[0], want[at]] = [want[at], null]; gone.delete(0) } gone.forEach((s) => { want[s] = null }); gone.clear() }
        if (k < 0.35) {
          const next = pick(ALL); log.push(next); h.apply(C.to(next))
          if (next !== d && d === 'collage') heroMoves()
          if (next === 'collage') { gone.forEach((s) => { want[s] = null }); gone.clear() }
          refill = true
        } else if (k < 0.45 && side === 'front') { const p = pick(titlePlaces(d)); log.push(p); h.apply(setTitlePlace(p)) }
        else if (k < 0.5) { log.push('colour'); h.apply(C.color(pick(['#ffffff', '#123456']))) }
        else if (k < 0.55) { log.push('pattern'); h.apply(C.pattern(pick(['dots', 'stripes']))) }
        else if (k < 0.65) {
          const n = pick([2, 3, 4] as const); log.push(`n${n}`); h.apply(C.count(n))
          if (d === 'collage') {
            // Photos past the end move into the empty cells before they are trimmed.
            for (let j = n; j < count; j++) { const hole = [...gone].filter((s) => s < n).sort()[0]; if (!gone.has(j) && hole !== undefined) { want[hole] = want[j]; want[j] = null; gone.delete(hole) } }
            gone.forEach((s) => { want[s] = null }); gone.clear(); count = n; refill = true
          }
        } else if (k < 0.75) {
          const slot = d === 'collage' ? Math.floor(r() * count) : 0, id = pick(free.filter((x) => x !== coverHeroId(b, side)))
          log.push(`pick ${slot} ${id}`); h.apply(C.put(id, slot)); put(slot, id)
        } else if (k < 0.83 && (els(b).length || d === 'photo')) {
          const slot = d === 'collage' ? pick([0, 1, 2, 3].filter((s) => s < count && !gone.has(s))) : 0, id = pick(free)
          log.push(`swap ${slot} ${id}`)
          if (d === 'photo') h.apply(setPagePaper(C.page(b).id, { background: 'photo', bgPhotoId: id, bgFade: 0 }))
          else h.apply(setPhoto(C.page(b).id, els(b).find((e) => e.photoId === want[slot])!.id, id))
          put(slot, id, true)
        } else if (k < 0.9 && d === 'collage' && count - gone.size > 1) {
          const slot = pick([0, 1, 2, 3].filter((s) => s < count && !gone.has(s)))
          log.push(`delete ${slot}`); h.apply(removeElement(C.page(b).id, els(b).find((e) => e.photoId === want[slot])!.id)); gone.add(slot)
        } else if (k < 0.93) {
          log.push('undo'); const was = JSON.stringify(b)
          h.apply(C.to(pick(ALL))); if (h.current !== b) h.undo()
          expect(JSON.stringify(h.current)).toBe(was)
        } else if (k < 0.96) { log.push('open'); h.apply(() => fromJson(toJson(b))) }
        else if (k < 0.98 && side === 'back') {
          log.push('refill'); h.apply(fillBackCover(its)); gone.forEach((s) => { want[s] = null }); gone.clear(); refill = true
        } else {
          log.push('rebuild'); h.apply((x) => autoLayout(x, its)); rebuilt = true; refill = true
          want = want.map((id, s) => (id && mine.has(id) && !gone.has(s) ? id : null)); gone.clear()
        }
        const now = h.current, nd = C.choice(now).design, at = `${side} seed ${seed}: ${log.join(' > ')}\n${JSON.stringify(before)}`
        const shown = nd === 'collage' ? cells(now, count) : coverPhotoIds(now, side).length ? [coverPhotoIds(now, side)[0]] : [coverHeroId(now, side)]
        shown.forEach((id, s) => {
          if (gone.has(s)) expect(id, at).toBeNull()
          else if (want[s] !== null) expect(id, `slot ${s} ${at}`).toBe(want[s])
          else { expect(refill, at).toBe(true); expect(id, at).toBeTruthy(); const dup = want.indexOf(id); if (dup >= 0) want[dup] = null; want[s] = id }
        })
        expect(new Set(shown.filter(Boolean)).size, at).toBe(shown.filter(Boolean).length)
        // The app's own choices never become picks.
        if (rebuilt) for (const id of C.saved(now).photoIds ?? []) expect(ever.has(id), at).toBe(true)
        if (nd === 'collage' && refill) expect(C.to('collage')(now), at).toBe(now)
      }
    }
  })
})

describe('the front', () => {
  const cover = COVERS.front.page
  const hero = (b: Book) => cover(b).elements.find((e): e is PhotoEl => e.type === 'photo' && e.role === 'cover-hero')
  const title = (b: Book) => cover(b).elements.find((e): e is TextEl => e.type === 'text' && e.role === 'title')!
  const patch = (b: Book, id: string, p: Partial<Element>) => updateElement(cover(b).id, id, p)(b)
  const to = COVERS.front.to

  it('moving the title keeps every photo of a collage, app-chosen, picked or swapped', () => {
    const b = to('collage')(built()), page = cover(b), second = page.elements.filter((e) => e.type === 'photo')[1]
    const deleted = removeElement(page.id, second.id)(b)
    for (const x of [b, setPhoto(page.id, second.id, 'p7')(b), setPhoto(page.id, hero(b)!.id, 'p7')(b), setPhoto(page.id, second.id, 'p0')(b), setCoverPhoto('p6', 2)(b), deleted]) {
      const top = setTitlePlace('top')(x)
      expect(coverPhotoIds(top)).toEqual(coverPhotoIds(x))
      expect(coverPhotoIds(setTitlePlace('bottom')(top))).toEqual(coverPhotoIds(x))
    }
    const two = setCoverDesign('collage', { items: items(2) })(built(2))
    expect(coverPhotoIds(setTitlePlace('top')({ ...two, photos: unbuilt().photos }))).toEqual(coverPhotoIds(two))
  })

  it('an older book\'s own cover photo stays through three rebuilds, with a page for each day\'s best photo', () => {
    const features = new Map(its.map((i, k) => [i.id, { sharpness: 2000 - 100 * k, meanLuma: 128, clipped: 0, dhash: '0'.repeat(16), isScreenshot: false } as unknown as Features]))
    const b = built(10, {}, features)
    for (const d of ['kraft', 'framed', 'photo'] as const) {
      const older = setPhoto(cover(b).id, hero(b)!.id, 'p1')(b)
      let x = d === 'kraft' ? older : to(d)(older)
      for (let i = 0; i < 3; i++) {
        x = autoLayout(x, its, features)
        expect(coverHeroId(x), `${d} ${i}`).toBe('p1')
        expect(x.cover!.photoIds).toEqual(['p1'])
      }
    }
    // One nobody changed gains nothing.
    expect(autoLayout(b, its, features).cover).toBeUndefined()
  })

  it('a caption on the cover photo comes back after designs without one, in the book\'s language', () => {
    const b0 = built(), b = patch(b0, hero(b0)!.id, { caption: 'At the beach' })
    for (const d of ALL.filter((x) => x !== 'kraft')) expect(hero(to('kraft')(to(d)(b)))!.caption, d).toBe('At the beach')
    const chain = to('kraft')(to('framed')(fromJson(toJson(to('plain')(b)))))
    expect(hero(chain)!.caption).toBe('At the beach')
    // Words the app wrote follow the language while they are only remembered.
    const day = b.pages.flatMap((p) => p.elements).find((e): e is PhotoEl => e.type === 'photo' && !!e.captionSaid && !!e.caption)!
    const said = patch(b0, hero(b0)!.id, { caption: day.caption, captionSaid: day.captionSaid })
    const lang = 'hi' as const
    const there = hero(to('kraft')(setLanguage(lang)(to('plain')(said))))!
    expect(there.caption).toBe(hero(setLanguage(lang)(said))!.caption)
    expect(there.captionSaid).toEqual(day.captionSaid)
  })

  it('a title the app sized is still the app\'s after the dates are deleted or it is worded anew', () => {
    const LONG = 'Monsoon weeks in Rajasthan and the long road to Jaisalmer', LONGER = `${LONG} and back again over the hills by the slow night train`
    for (const preset of ['8in', 'A5-landscape']) for (const t of ['Goa', LONG]) {
      const trim = { w: PAGE_PRESETS[preset].w, h: PAGE_PRESETS[preset].h, preset }
      const b0 = built(10, { title: t, trim }), usual = title(b0).sizePt
      for (const d of ALL) {
        const b = to(d)(b0)
        const dates = cover(b).elements.find((e) => e.type === 'text' && e.role === 'dates')!
        expect(title(to('kraft')(removeElement(cover(b).id, dates.id)(b))).sizePt, `${d} ${t}`).toBeCloseTo(usual, 6)
        // Worded anew twice, each time with a change of design in between.
        const once = to('window')(patch(b, title(b).id, { text: LONGER }))
        const again = to('kraft')(patch(once, title(once).id, { text: 'Rain' }))
        expect(title(again).sizePt, `${d} ${t}`).toBeCloseTo(usual, 6)
        const own = to('kraft')(patch(once, title(once).id, { sizePt: 21 }))
        expect(title(own).sizePt).toBe(21)
      }
    }
  })

  it('only photos in the book count for a design', () => {
    const plain = to('plain')(built())
    expect(designProblem({ ...plain, photos: [], picks: [] }, 'framed')).toBe('Add a photo to the book first')
    const less = { ...plain, photos: plain.photos.slice(1), picks: plain.picks.slice(1) }
    expect(designProblem(less, 'framed')).toBe('Choose a cover photo first')
    const back = setBackDesign('plain', its)(setBackPhoto('p5')(built()))
    expect(designProblem({ ...back, photos: [], picks: [] }, 'framed', 'back')).toBe('Add a photo to the book first')
    const lost = { ...back, photos: back.photos.filter((p) => p.id !== 'p5'), picks: back.picks.filter((id) => id !== 'p5') }
    expect(coverHeroId(setBackDesign('framed', its)(lost), 'back')).not.toBe('p5')
  })
})
