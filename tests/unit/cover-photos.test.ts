// The photos of the front and the back cover, slot by slot: what stays through every change, what the owner's own swaps
// and deletions mean, what a rebuild may choose again, and what is remembered of a photo no design shows.
import { describe, expect, it, vi } from 'vitest'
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

// Many books are laid out per test, which can pass the usual 5 s on a busy computer.
vi.setConfig({ testTimeout: 30_000 })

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
type Size = Pick<Book, 'trim' | 'bleed'>
const paper = (preset: string): Op => setTrim({ w: PAGE_PRESETS[preset].w, h: PAGE_PRESETS[preset].h, preset })
const ROLES = ['cover-hero', 'cover-extra', 'back-hero']
const near = (a: Box, b: Box) => (['x', 'y', 'w', 'h'] as const).every((k) => Math.abs(a[k] - b[k]) < 1e-6)

describe.each(['front', 'back'] as const)('the photos of the %s', (side: CoverSide) => {
  const C = COVERS[side]
  const els = (b: Book) => C.page(b).elements.filter((e): e is PhotoEl => e.type === 'photo' && ROLES.includes(e.role ?? ''))
  /** The photo in each cell of a collage of `n`, laid out for one of `sizes`; every photo must be in a cell of its own. */
  const cellEls = (b: Book, n: 2 | 3 | 4 = 3, sizes: readonly Size[] = [b]): (PhotoEl | undefined)[] => {
    const at = sizes.map(({ trim, bleed }) => photoBoxes({ ...b, trim, bleed }, { ...C.choice(b), photoCount: n }, side).photos.map((box) => els(b).filter((e) => near(e.box, box))))
    const found = at.find((list) => list.flat().length === els(b).length) ?? at[0]
    expect(found.flat(), 'a photo outside the cells').toHaveLength(els(b).length)
    return found.map((list) => { expect(list.length).toBeLessThan(2); return list[0] })
  }
  const cells = (b: Book, n: 2 | 3 | 4 = 3, sizes?: readonly Size[]): (string | null)[] => cellEls(b, n, sizes).map((e) => e?.photoId ?? null)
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

  it('photos exchanged, moved or left alone on the page keep their cells when the page size or the bleed changes', () => {
    const sizes: [string, Op][] = [['A4', paper('A4')], ['A4-landscape', paper('A4-landscape')], ['bleed', (b) => ({ ...b, bleed: b.bleed + 2 })], ['no bleed', (b) => ({ ...b, bleed: 0 })]]
    for (const n of [2, 3, 4] as const) {
      const b0 = C.count(n)(collage()), was = cells(b0, n), free = others(b0)
      // Every cell keeps its photo, gets a new one, gets that of another cell, or loses it (of four cells, a part of these).
      const kinds = 2 + n
      for (let m = 0; m < kinds ** n; m += n === 4 ? 17 : 1) {
        const want = was.map((_, i) => { const k = Math.floor(m / kinds ** i) % kinds; return k === 0 ? free[i] : k === 1 ? null : was[k - 2] })
        if (want.every((id) => id === null)) continue
        let b = b0
        want.forEach((id, i) => { if (id !== null && id !== was[i]) b = swap(b, i, id) })
        for (let i = n - 1; i >= 0; i--) if (want[i] === null) b = drop(b, i)
        for (const [name, size] of sizes) {
          const at = `${name} ${JSON.stringify([was, want])}`, x = size(b)
          const re = cells(autoLayout(x, its), n)
          want.forEach((id, i) => { if (id !== null && id !== was[i]) expect(re[i], at).toBe(id) })
          expect(re.every(Boolean), at).toBe(true)
          const again = cells(C.to('collage')(C.to('plain')(x)), n)
          // The cover photo is the first one there, when its own was deleted.
          if (want[0] !== null) want.forEach((id, i) => { if (id !== null) expect(again[i], at).toBe(id) })
          if (side === 'front') expect(cells(setTitlePlace('top')(x), n), at).toEqual(want)
        }
      }
    }
  })

  it('a pick after the bleed changed goes into the empty cell between the photos as they are laid out', () => {
    const b0 = collage(), b = drop(b0, 1), id = others(b0)[0], wide = { ...b, bleed: b.bleed + 2 }
    const put = C.put(id, 1)(wide), was = cells(b)
    expect(cells(put, 3, [b])).toEqual([was[0], id, was[2]])
    expect(cells(C.to('collage')(C.to('plain')(put)))).toEqual([was[0], id, was[2]])
  })

  it('filling a deleted first photo takes none that another cell shows', () => {
    const b = collage(), was = cells(b), moved = swap(b, 1, was[0]!), d = drop(moved, 0)
    for (const op of [C.to('collage'), C.count(3), ...(side === 'back' ? [fillBackCover(its)] : []), (x: Book) => autoLayout(x, its)]) {
      const now = cells(op(d))
      expect(now[1]).toBe(was[0])
      expect(now[0]).toBeTruthy()
      expect(new Set(now).size).toBe(3)
    }
    expect(cells(C.to('collage')(d)).slice(1)).toEqual([was[0], was[2]])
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

  it('photos moved or resized by hand in a collage of two stay in their cells once the book has more', () => {
    const two = C.to('collage', items(2))(built(2)), was = coverPhotoIds(two, side)
    const grown = (b: Book): Book => ({ ...b, photos: unbuilt().photos, picks: unbuilt().picks })
    const byHand: [string, (e: Box, i: number) => Box][] = [
      ['nudged', (e, i) => ({ ...e, x: e.x + (i ? -5 : 5), y: e.y + 5 })], ['nudged far', (e, i) => ({ ...e, x: e.x + (i ? -10 : 10), y: e.y + 10 })],
      ['resized', (e) => ({ ...e, w: e.w * 0.9, h: e.h * 0.9 })], ['resized low', (e) => ({ ...e, y: e.y + e.h * 0.4, h: e.h * 0.6 })],
    ]
    for (const [name, change] of byHand) for (const open of [false, true]) {
      const moved = [0, 1].reduce((b, i) => patch(b, i, { box: change(els(b)[i].box, i) }), two)
      const b = grown(open ? fromJson(toJson(moved)) : moved)
      expect(coverPhotoIds(b, side), name).toEqual(was)
      expect(C.saved(autoLayout(b, its)).photoIds, name).toBeUndefined()
      expect(cells(C.count(3)(b)).slice(0, 2), name).toEqual(was)
      // One the owner swapped in is a pick, in its own cell.
      for (const slot of [0, 1]) {
        const re = autoLayout(swap(b, slot, 'p7'), its)
        expect(cells(re)[slot], `${name} ${slot}`).toBe('p7')
        expect(C.saved(re).photoIds, `${name} ${slot}`).toEqual(['p7'])
      }
    }
    // The number is read back only when it is one a collage has.
    for (const [count, want] of [[2, 2], [4, 4], [5, undefined], ['2', undefined]] as const) {
      const o = JSON.parse(toJson(two))
      o[side === 'back' ? 'backCover' : 'cover'].placedOn.count = count
      expect(C.saved(fromJson(JSON.stringify(o))).placedOn).toEqual({ w: two.trim.w, h: two.trim.h, bleed: two.bleed, ...(want ? { count: want } : {}) })
    }
  })

  it('a photo the owner had there twice and deleted is not filled in twice', () => {
    const b0 = collage(), was = cells(b0)
    const twice = C.count(3)(C.count(4)(swap(b0, 1, was[0]!)))
    expect(cells(twice)).toEqual([was[0], was[0], was[2]])
    const fills: Op[] = [C.to('collage'), C.count(3), (x) => C.to('collage')(C.to('framed')(x)), (x) => C.to('collage')(C.to('plain')(x)), (x) => autoLayout(x, its), ...(side === 'back' ? [fillBackCover(its)] : [])]
    const framed = C.to('framed')(twice)
    for (const op of fills) for (const [name, b] of [['one', drop(twice, 1)], ['the other', drop(twice, 0)], ['both', drop(drop(twice, 1), 0)], ['as the only photo', C.to('framed')(drop(framed, 0))]] as const) {
      const x = C.to('collage')(op(b)), now = cells(x)
      expect(now.every(Boolean), name).toBe(true)
      expect(new Set(now).size, `${name} ${JSON.stringify(now)}`).toBe(3)
      expect(now, name).toContain(was[2])
    }
  })

  it('a list of placed photos that is too short loses no pick while the design shows fewer', () => {
    const b0 = collage(), [r, s] = others(b0), b = C.put(s, 2)(C.put(r, 1)(b0)), was = cells(b)
    for (const d of ['framed', 'photo', 'plain', 'pattern'] as const) for (const n of [1, 2]) {
      const o = JSON.parse(toJson(C.to(d)(b))), saved = o[side === 'back' ? 'backCover' : 'cover']
      saved.placedIds = saved.placedIds.slice(0, n)
      const open = fromJson(JSON.stringify(o))
      for (const x of [open, C.to('split')(open), C.to('plain')(open)]) expect(cells(C.to('collage')(x)), `${d} ${n}`).toEqual(was)
      const re = C.to('collage')(autoLayout(open, its))
      expect(cells(re).slice(1), `${d} ${n}`).toEqual([r, s])
      expect(C.saved(re).photoIds, `${d} ${n}`).toEqual([r, s])
    }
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

  it('one bad entry in placedIds loses no pick, shown or not', () => {
    const b0 = collage(), [r, s] = others(b0), b = C.put(s, 2)(C.put(r, 1)(b0)), was = cells(b)
    for (const x of [b, C.to('framed')(b)]) for (const bad of [[was[0], 'gone', s], ['gone', r, s], [was[0], r, 3], [null, r, s]]) {
      const o = JSON.parse(toJson(x))
      o[side === 'back' ? 'backCover' : 'cover'].placedIds = bad
      const open = fromJson(JSON.stringify(o))
      expect([...C.saved(open).photoIds!].sort()).toEqual([r, s].sort())
      expect(cells(C.to('collage')(open))).toEqual(was)
      expect(cells(C.to('collage')(autoLayout(open, its))).slice(1)).toEqual([r, s])
    }
    // The size the page was laid out for is dropped alone when it is damaged.
    for (const bad of ['x', { w: 200 }, { w: 200, h: -1, bleed: 3 }, { w: 200, h: 200, bleed: null }]) {
      const o = JSON.parse(toJson(b))
      o[side === 'back' ? 'backCover' : 'cover'].placedOn = bad
      const open = fromJson(JSON.stringify(o))
      const { placedOn: _on, ...rest } = C.saved(b)
      void _on
      expect(C.saved(open)).toEqual(rest)
      expect(cells(C.count(3)(open))).toEqual(was)
    }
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
      const ever = new Set<string>(), twice = new Set<string>()
      let count: 2 | 3 | 4 = 3
      // The page sizes and bleeds so far: the page is laid out for one of them.
      const sizes: Size[] = [start]
      const put = (slot: number, id: string, onPage = false) => {
        const old = want[slot], isShown = (s: number) => C.choice(h.current).design === 'collage' && s < count
        // On the page a photo can be shown twice; a pick changes places with it. A swap on the page is only known at the
        // next change, so several in a row may leave another photo in a slot not shown, as may one shown twice before.
        const at = [0, 1, 2, 3].filter((s) => s !== slot && want[s] === id && !gone.has(s))
        const other = at.find(isShown)
        if (!onPage && other !== undefined) want[other] = old
        for (const s of at) if (!isShown(s)) want[s] = null
        want[slot] = id; gone.delete(slot)
        if (old !== null && !want.includes(old)) mine.delete(old)
        mine.add(id); ever.add(id)
      }
      for (let i = 0; i < 25; i++) {
        const b = h.current, d = C.choice(b).design, k = r(), before = { want: [...want], gone: new Set(gone), mine: new Set(mine), count }
        const shownIds = coverPhotoIds(b, side), free = its.map((x) => x.id).filter((id) => !shownIds.includes(id))
        const rebuild = () => {
          const { placedIds, photoIds } = C.saved(h.current)
          // A photo swapped out and back before any other change is still where the app put it.
          const isBack = (id: string, s: number) => placedIds?.[s] === id && !photoIds?.includes(id)
          h.apply((x) => autoLayout(x, its)); rebuilt = true; refill = true
          want = want.map((id, s) => (id && mine.has(id) && !gone.has(s) && !isBack(id, s) ? id : null)); gone.clear()
        }
        const now0 = () => cellEls(b, count, sizes)
        let refill = false, rebuilt = false
        /** What the first cell shows once its photo is deleted and the design has one photo only: the next one still there. */
        const heroMoves = () => { if (gone.has(0)) { const at = [1, 2, 3].find((s) => s < count && !gone.has(s))!; [want[0], want[at]] = [want[at], null]; gone.delete(0) } gone.forEach((s) => { want[s] = null }); gone.clear() }
        if (k < 0.35) {
          const next = r() < 0.5 ? 'collage' : pick(ALL); log.push(next); h.apply(C.to(next))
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
          const slot = d === 'collage' ? Math.floor(r() * count) : 0, id = pick(d === 'collage' ? its.map((x) => x.id) : free.filter((x) => x !== coverHeroId(b, side)))
          log.push(`pick ${slot} ${id}`); const same = d === 'collage' && !gone.has(slot) && want[slot] === id
          if (same) expect(C.put(id, slot)(b)).toBe(b)
          else { const hole = gone.has(slot), other = want.findIndex((x, s) => x === id && s !== slot && s < count && !gone.has(s)); h.apply(C.put(id, slot)); put(slot, id); if (hole && d === 'collage' && other >= 0) gone.add(other) }
        } else if (k < 0.79 && (els(b).length || d === 'photo')) {
          const slot = d === 'collage' ? pick([0, 1, 2, 3].filter((s) => s < count && !gone.has(s))) : 0, id = pick(its.map((x) => x.id).filter((x) => x !== want[slot]))
          log.push(`swap ${slot} ${id}`)
          if (d === 'photo') h.apply(setPagePaper(C.page(b).id, { background: 'photo', bgPhotoId: id, bgFade: 0 }))
          else h.apply(setPhoto(C.page(b).id, (d === 'collage' ? now0()[slot]! : els(b)[0]).id, id))
          put(slot, id, true)
        } else if (k < 0.85 && d === 'collage' && count - gone.size > 1) {
          const live = [0, 1, 2, 3].filter((s) => s < count && !gone.has(s)), s = pick(live), t = pick(live.filter((x) => x !== s)), at = now0(), [x, y] = [want[s]!, want[t]!]
          log.push(`exchange ${s} ${t}`); h.apply((z) => setPhoto(C.page(z).id, at[t]!.id, x)(setPhoto(C.page(z).id, at[s]!.id, y)(z)))
          want = want.map((id, j) => (j >= count && (id === x || id === y) ? null : id))
          want[s] = y; want[t] = x
          if (x !== y) for (const id of [x, y]) { mine.add(id); ever.add(id) }
        } else if (k < 0.89) {
          const size = pick([{ trim: { w: 210, h: 297, preset: 'A4' } }, { trim: { w: 297, h: 210, preset: 'A4-landscape' } }, { bleed: 0 }, { bleed: 5 }])
          log.push(JSON.stringify(size)); h.apply((x) => ({ ...x, ...size })); sizes.push(h.current)
          if (r() < 0.7) { log.push('rebuild'); rebuild() }
        } else if (k < 0.92 && d === 'collage' && count - gone.size > 1) {
          const slot = pick([0, 1, 2, 3].filter((s) => s < count && !gone.has(s)))
          log.push(`delete ${slot}`); h.apply(removeElement(C.page(b).id, now0()[slot]!.id)); gone.add(slot)
          // Filled again it is the app's choice, even if that is the same photo.
          if (want.filter((x, s) => x === want[slot] && !gone.has(s)).length === 0) mine.delete(want[slot]!)
        } else if (k < 0.94) {
          log.push('undo'); const was = JSON.stringify(b)
          h.apply(C.to(pick(ALL))); if (h.current !== b) h.undo()
          expect(JSON.stringify(h.current)).toBe(was)
        } else if (k < 0.96) { log.push('open'); h.apply(() => fromJson(toJson(b))) }
        else if (k < 0.98 && side === 'back') {
          log.push('refill'); h.apply(fillBackCover(its)); gone.forEach((s) => { want[s] = null }); gone.clear(); refill = true
        } else {
          log.push('rebuild'); rebuild()
        }
        const now = h.current, nd = C.choice(now).design, at = `${side} seed ${seed}: ${log.join(' > ')}\n${JSON.stringify(before)}`
        const shown = nd === 'collage' ? cells(now, count, sizes) : coverPhotoIds(now, side).length ? [coverPhotoIds(now, side)[0]] : [coverHeroId(now, side)]
        shown.forEach((id, s) => {
          if (gone.has(s)) expect(id, at).toBeNull()
          else if (want[s] !== null) expect(id, `slot ${s} ${at}`).toBe(want[s])
          else {
            expect(refill, at).toBe(true); expect(id, at).toBeTruthy()
            // What the app adds is nowhere else on the cover; a photo the owner had there twice may come back twice.
            if (!twice.has(id!)) expect(shown.filter((x) => x === id), at).toHaveLength(1)
            want = want.map((x, j) => (x === id && j >= shown.length ? null : x)); want[s] = id
          }
        })
        shown.forEach((id, s) => { if (id && shown.indexOf(id) !== s) twice.add(id) })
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

  it('a cover photo the app chose is never taken for the owner\'s, whatever happens to day one', () => {
    for (const d of ['kraft', 'framed', 'cloth', 'plain', 'photo', 'collage'] as const) for (const change of ['deleted', 'swapped', 'none'] as const) {
      const b = built(), first = b.pages.find((p) => p.kind === 'content')!, el = first.elements.find((e) => e.type === 'photo')!
      const x = change === 'deleted' ? removeElement(first.id, el.id)(b) : change === 'swapped' ? setPhoto(first.id, el.id, 'p7')(b) : b
      const y = to(d)(fromJson(toJson(x)))
      expect(y.cover?.photoIds, `${d} ${change}`).toBeUndefined()
      const less = (z: Book) => ({ ...z, picks: z.picks.filter((id) => id !== 'p0') })
      expect(coverHeroId(autoLayout(less(y), its)), `${d} ${change}`).toBe('p1')
      expect(coverHeroId(autoLayout(less(autoLayout(y, its)), its)), `${d} ${change}`).toBe('p1')
    }
  })

  it('an older book\'s own cover photo stays through three rebuilds, with a page for each day\'s best photo', () => {
    const features = new Map(its.map((i, k) => [i.id, { sharpness: 2000 - 100 * k, meanLuma: 128, clipped: 0, dhash: '0'.repeat(16), isScreenshot: false } as unknown as Features]))
    // A book made before covers noted their photos.
    const { cover: _new, ...b } = built(10, {}, features)
    void _new
    for (const d of ['kraft', 'framed', 'photo'] as const) {
      const older = setPhoto(cover(b).id, hero(b)!.id, 'p1')(b)
      let x = d === 'kraft' ? older : to(d)(older)
      for (let i = 0; i < 3; i++) {
        x = autoLayout(x, its, features)
        expect(coverHeroId(x), `${d} ${i}`).toBe('p1')
        expect(x.cover!.photoIds).toEqual(['p1'])
      }
    }
    // One nobody changed gains no pick, only the note of what the app placed.
    expect(autoLayout(b, its, features).cover).toEqual({ design: 'kraft', placedIds: ['p0'] })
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
