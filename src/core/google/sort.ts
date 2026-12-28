// What belongs together among the files of downloads from Google Photos: a photo and its JSON file, an original and its
// edited copy, a live photo and its video, one photo that came twice. Several downloads may lie together and have the
// same names in them (two people's iPhones both have an IMG_0001), so a file is known by where it came from, and two
// photos are one only when they hold the same. Everything here takes time in proportion to the number of files, and stops
// now and then so that a page can go on meanwhile.
import { strength, type Claim } from './evidence'
import { baseOf, folderOf, folderPlace, nameParts } from './sidecar'

export interface Found {
  /** '/'-separated, in the zip or the trip folder. */
  path: string
  size: number
  /** The zip it is in; the same object for all of one zip. */
  zip?: { name: string }
  /** Equal for files of equal size that hold the same (a checksum); left out when that is not known. */
  content?: number
}

const ADDED = '.supplemental-metadata'
/** Google keeps about 46 characters of a name; a shorter match within the photo's own name is no match. */
const CUT = 40, CUT_MOST = 64

/** Google's words for an edited copy. Any other word after a dash is a person's own. */
const EDITED = new Set(['edited', 'effects', 'bearbeitet', 'modifié', 'editado', 'editada', 'ha editado', 'editat', 'modificato', 'modificata', 'bewerkt', 'edytowane', 'redigerad', 'redigeret', 'redigert', 'muokattu', 'upraveno', 'düzenlendi', 'изменено', '編集済み', '已修改', '수정됨'].map((w) => w.normalize('NFC').toLowerCase()))
/** Google's names for the folder of a whole year, where they are known; others are told by what is in them. */
const YEAR = /^(?:photos from|fotos von|photos de|fotos de|foto del|foto da|foto['’]s uit) (?:19|20)\d\d$/i
const HAS_YEAR = /(?:^|\D)(?:19|20)\d\d(?:\D|$)/
/** `takeout-20250110T101500Z-1-002`: all parts of one download have the same up to the Z. */
const STAMP = /^(.*?\d{8}T\d{6}Z)(?:[-_ .(]|$)/i
/** So many files of one name, and photos of names that begin alike, are looked at. With more nobody can tell. */
const VARIANTS = 8, ALIKE = 30
/** `beach(1)` as `beach` and `(1)`. */
const NUMBERED = /^([^]*?)(\(\d+\))$/

export type StandIns<T> = Map<T, { by: T; as: 'edited' | 'twice' }>
export interface Sorted<T> {
  /** The JSON files that may be a photo's: beside it, beside the same photo elsewhere, and beside its original. */
  claims: Map<T, Claim<T>[]>
  /** For an edited copy that may be of several photos, so that it is paired with none: the JSON files of each. */
  either: Map<T, Claim<T>[][]>
  /** The file that stands in for a photo, among those there are: its edited copy, or the same one in another place. That may have one itself. */
  standIns(among?: (it: T) => boolean): StandIns<T>
  /** The same photos, itself among them; and their edited copies. */
  sameAs(it: T): readonly T[]
  editsOf(it: T): readonly T[]
  /** Videos that are the moving part of a photo. */
  live: Set<T>
  /** Folders (see `folderOf`) that hold a whole year. */
  years: Set<string>
  /** Folders with photos that were seen in another folder too. */
  again: Set<string>
  /** JSON files that have to be read before this can be relied on: it is to be done again then. */
  unread: Set<T>
  /** Photos of one name and size that may be the same, of which `content` is not known. */
  unsettled: T[][]
}
export interface SortOptions<T> {
  /** The files are known to come from Google Photos; otherwise one that was read has to bear it out. */
  google?: boolean
  /** The title in a JSON file; null for one that is not Google's, undefined for one not yet read. */
  read?(json: T): { title: string | null } | null | undefined
}

/** One file, or that there are several that differ. */
interface One<T> { it: T; many: boolean }
const differ = (a: Found, b: Found) => a !== b && (a.content === undefined || a.content !== b.content || a.size !== b.size)
function add<K, T extends Found>(m: Map<K, One<T>>, k: K, it: T): void {
  const o = m.get(k)
  if (!o) m.set(k, { it, many: false })
  else if (!o.many && differ(o.it, it)) o.many = true
}
function at<K, V>(m: Map<K, V>, k: K, none: () => V): V {
  let v = m.get(k)
  if (v === undefined) m.set(k, (v = none()))
  return v
}

/** The photos whose names begin alike, and whether these are more than one name with numbers. */
interface Alike { name: string; names: Set<string>; mixed: boolean }

interface Known<T> { it: T; folder: string; base: string; stem: string; ext: string; n: string; /** The nearest first: its zip or Takeout folder, its download, anything. */ scopes: string[]; stamp: string | null }

/** Goes on for so many files at a time. */
const STRIDE = 100

function* steps<T extends Found>(photos: readonly T[], jsons: readonly T[], videos: readonly T[], { google = false, read }: SortOptions<T>): Generator<void, Sorted<T>> {
  const claims = new Map<T, Claim<T>[]>(), either = new Map<T, Claim<T>[][]>(), live = new Set<T>(), years = new Set<string>(), again = new Set<string>(), unread = new Set<T>(), unsettled: T[][] = []
  const groupOf = new Map<T, T[]>(), editOf = new Map<T, T>(), originalOf = new Map<T, T>()
  const sameAs = (it: T): readonly T[] => groupOf.get(it) ?? [it]
  const editsOf = (it: T): T[] => sameAs(it).flatMap((o) => { const e = editOf.get(o); return e ? sameAs(e) : [] })
  function standIns(among: (it: T) => boolean = () => true): StandIns<T> {
    const out: StandIns<T> = new Map()
    for (const [o, e] of editOf) if (among(o) && among(e)) out.set(o, { by: e, as: 'edited' })
    for (const g of groups) {
      const here = g.filter(among)
      if (here.length < 2) continue
      const first = here.find((it) => !years.has(folderOf(it.path))) ?? here[0], edit = here.map((it) => out.get(it)).find((s) => s?.as === 'edited')
      for (const it of here) if (it !== first && !out.has(it)) out.set(it, { by: first, as: 'twice' })
      if (edit && !out.has(first)) out.set(first, edit)
    }
    return out
  }
  const groups: T[][] = [], result: Sorted<T> = { claims, either, standIns, sameAs, editsOf, live, years, again, unread, unsettled }
  if (!google && !jsons.length) return result
  let done = 0
  const tired = () => ++done % STRIDE === 0

  const zips = new Map<object, number>()
  const know = (it: T): Known<T> => {
    const zip = it.zip ? at(zips, it.zip, () => zips.size + 1) : 0
    const root = folderPlace(it.path), last = root === '' ? it.zip?.name ?? '' : root.slice(root.lastIndexOf('/') + 1)
    const mark = STAMP.exec(last)?.[1] ?? null
    // A zip's own name says when all of it was made; the name of a folder, only what that folder is.
    const stamp = mark === null ? null : root === '' ? `|${mark}` : `${zip}|${root.slice(0, root.length - last.length)}|${mark}`
    return { it, folder: folderOf(it.path), ...nameParts(it.path), scopes: [`o${zip}|${root}`, ...(stamp === null ? [] : [`d${stamp}`]), 'a'], stamp }
  }
  const all: Known<T>[] = [], known = new Map<T, Known<T>>()
  for (const it of photos) { const k = know(it); all.push(k); known.set(it, k); if (tired()) yield }
  const key = (...parts: string[]) => parts.join('\n')
  /** Where a photo's edited copy or video can be: its download, or its zip. */
  const near = (p: Known<T>) => p.scopes[p.scopes.length - 2]
  /** Where else something may be of the same download as far as names tell; there `u` holds what says nothing of when it was made. */
  const perhaps = (p: Known<T>) => (p.stamp ? [near(p), 'u'] : ['a'])

  const exact = new Map<string, One<T>>()
  const stems = new Map<string, Map<string, One<T>>>()
  /** The endings of photos of a name that are here, or that a JSON file is there for. */
  const endings = new Map<string, Set<string>>()
  for (const p of all) {
    for (const s of p.scopes) {
      add(exact, key(s, p.folder, p.base), p.it)
      add(at(stems, key(s, p.folder, p.stem, p.n), () => new Map<string, One<T>>()), p.ext, p.it)
    }
    for (const s of p.stamp ? p.scopes : [...p.scopes, 'u']) at(endings, key(s, p.folder, p.stem, p.n), () => new Set<string>()).add(p.ext)
    if (tired()) yield
  }

  /** Bodies of JSON names, by folder, that may be a part of a photo's name only; and the photos they may be of. */
  const shared = new Map<string, Alike | null>()
  const index = new Map<string, { it: T; body: string }[]>(), rows = new Map<string, { it: T; n: string }[]>(), stampOf = new Map<T, string | null>()
  const albums = new Set<string>()
  for (const it of jsons) {
    if (tired()) yield
    const j = know(it), m = /^([^]*?)(\(\d+\))?\.json$/i.exec(j.base)
    if (!m) continue
    const body = m[1], n = m[2] ?? ''
    stampOf.set(it, j.stamp)
    shared.set(key(j.folder, body.toLowerCase()), null)
    for (const s of j.scopes) {
      const l = at(index, key(s, j.folder, body.toLowerCase(), n), () => [])
      if (l.length <= VARIANTS && !l.some((o) => o.body === body && !differ(o.it, it))) l.push({ it, body })
    }
    for (const s of j.scopes) { const l = at(rows, key(s, j.folder, body.toLowerCase()), () => []); if (l.length <= VARIANTS) l.push({ it, n }) }
    // `beach.jpg.supplemental-meta(1)` is of a `beach(1).jpg`, whether that is here or not.
    const of = /^([^]+)(\.(?:jpe?g|png|hei[cf]|dng))(\.[a-z-]*)?$/i.exec(body)
    if (of && ADDED.startsWith(of[3] ?? '')) {
      const [, stem = of[1], own = ''] = n ? [] : NUMBERED.exec(of[1]) ?? []
      for (const s of j.stamp ? j.scopes : [...j.scopes, 'u']) at(endings, key(s, j.folder, stem, n || own), () => new Set<string>()).add(of[2])
    }
    // metadata.json, in the person's language: an album's
    if (body.length < CUT && !body.includes('.') && !stems.has(key('a', j.folder, body, n))) albums.add(j.folder)
  }

  const wordOf = (p: Known<T>) => { const dash = p.stem.lastIndexOf('-'); return dash > 0 && EDITED.has(p.stem.slice(dash + 1).toLowerCase()) }
  /** All parts of a photo's name that a JSON file's name may have been cut to, but for the usual ones with the ending. */
  const cuts = (p: Known<T>): string[] => {
    const name = p.stem + p.ext, out = [p.stem]
    for (let to = Math.min(CUT_MOST, name.length - 1); to >= CUT; to--) if (to !== p.stem.length) out.push(name.slice(0, to))
    return out
  }
  if (shared.size) for (const p of all) {
    if (tired()) yield
    if (wordOf(p)) continue
    const name = p.stem + p.ext
    for (const cut of cuts(p)) {
      const k = key(p.folder, cut.toLowerCase()), was = shared.get(k)
      if (was === undefined) continue
      if (was === null) { shared.set(k, { name, names: new Set([p.base]), mixed: false }); continue }
      if (was.name !== name) was.mixed = true
      if (was.names.size <= ALIKE) was.names.add(p.base)
    }
  }

  /** The JSON files that may be of what lies at this very path, near ones first. */
  function beside(p: Known<T>): Claim<T>[] {
    const out: Claim<T>[] = [], seen = new Set<T>()
    // What Google numbered, and one that is itself called `beach(1)`.
    const names: [string, string][] = p.n ? [[p.stem + p.ext, p.n], [p.stem + p.n + p.ext, '']] : [[p.stem + p.ext, '']]
    for (const s of p.scopes) {
      // Which of them a file here is of, nobody can say; but any may be this one's, so that one of the same photo elsewhere is no surer.
      const many = !!exact.get(key(s, p.folder, p.base))?.many
      if (many && s !== 'a') return out
      let sure = false
      const look = (body: string, n: string, whole: boolean) => {
        const there = index.get(key(s, p.folder, body.toLowerCase(), n))
        if (!there || there.length > VARIANTS) return
        // Where names of several photos were cut alike, Google's numbers tell the files apart, and not the photos of one name.
        const alike = whole ? null : shared.get(key(p.folder, body.toLowerCase()))
        if (alike?.mixed && (p.n || alike.names.size > ALIKE)) return
        const row = n && !whole ? rows.get(key(s, p.folder, body.toLowerCase()))! : []
        if (row.length > VARIANTS) return
        for (const { it: json, body: as } of there) {
          const theirs = stampOf.get(json)
          if (seen.has(json) || (s === 'a' && theirs !== p.stamp)) continue // of another download, as far as names tell
          seen.add(json)
          if (many) { if (whole) out.push({ json, of: p.it.path, whole, ...(n ? { given: true } : {}), near: 1.5, mine: true, doubt: true }); continue }
          if (whole && as === body && n === '') sure = true
          out.push({ json, of: p.it.path, whole, ...(n ? { given: true } : {}), ...(row.length > 1 ? { row: row.map((o) => o.it).filter((o) => o !== json) } : {}), ...(as === body ? {} : { strict: true }), near: s === 'a' ? 2 : s[0] === 'd' ? 1 : 0, mine: true, ...(alike?.mixed ? { rivals: alike.names } : {}) })
        }
      }
      for (const [name, n] of names) for (let to = ADDED.length; to >= 0; to--) look(name + ADDED.slice(0, to), n, true)
      // A numbered photo's own number is never cut away: without it the file is of the one that has none.
      for (const [name, n] of names) for (let to = Math.min(CUT_MOST, name.length - 1), least = n === p.n ? CUT : Math.max(CUT, (p.stem + p.n).length); to >= least; to--) look(name.slice(0, to), n, false)
      look(p.stem, p.n, false)
      if (p.n) look(p.stem + p.n, '', false)
      // Files of names cut alike are numbered as they come, so one with a number may be of this photo too.
      if (s !== 'a' && !p.n) for (const cut of cuts(p)) for (const { it: json, n } of rows.get(key(s, p.folder, cut.toLowerCase())) ?? []) if (n && !seen.has(json)) {
        seen.add(json)
        out.push({ json, of: p.it.path, whole: false, near: s[0] === 'd' ? 1 : 0, mine: true, doubt: true })
      }
      if (sure) break // nothing further away can count for more
    }
    return out
  }
  /** The name an edited copy's original has: with the number at the end, as Google gives it, or before the word, as of a photo itself called `beach(1)`. */
  const originalName = (p: Known<T>): [string, string] => {
    const rest = p.stem.slice(0, p.stem.lastIndexOf('-')), inner = p.n ? null : NUMBERED.exec(rest)
    return inner ? [inner[1], inner[2]] : [rest, p.n]
  }
  const stills = (p: Known<T>, stem: string, n: string) => stems.get(key(near(p), p.folder, stem, n))
  const own = new Map<T, Claim<T>[]>()
  /** Edited copies by their name, for which a JSON file is there far away only: that may be of someone's own photo so called, or of this one. */
  const unsure = new Set<T>()
  if (index.size) for (const p of all) {
    if (tired()) yield
    let l = beside(p)
    if (l.some((c) => c.near === 2) && wordOf(p)) { l = l.filter((c) => c.near < 2); if (!l.length) unsure.add(p.it) }
    if (l.length) own.set(p.it, l)
  }
  const counts = (c: Claim<T>): boolean => {
    if (c.doubt) return false
    if (google && c.whole && !c.strict) return true
    const it = read?.(c.json)
    if (it === undefined) { unread.add(c.json); return true }
    return it !== null && strength(c, it.title) > 0
  }
  // All of them, so that what has to be read is known at once.
  const borneOut = (l: readonly Claim<T>[] | undefined): boolean => !!l && l.map(counts).includes(true)
  /** Whether a JSON file is there for this photo itself, here or beside the same one elsewhere. */
  const hasOwn = (it: T): boolean => sameAs(it).slice(0, ALIKE).map((o) => borneOut(own.get(o))).includes(true)

  const edited = all.filter(wordOf)
  const stillsOf = new Map(edited.map((p) => [p.it, stills(p, ...originalName(p))]))

  // The same photo in several places, where Google may have given it another number.
  const namesakes = new Map<string, T[]>()
  for (const p of all) { if (p.it.size) at(namesakes, key(p.stem + p.ext, String(p.it.size)), () => []).push(p.it); if (tired()) yield }
  /** An edited copy has no JSON: its original's says as much of it. */
  const isGoogles = (it: T) => borneOut(own.get(it)) || [...stillsOf.get(it)?.values() ?? []].some((o) => borneOut(own.get(o.it)))
  for (const l of namesakes.values()) {
    if (tired()) yield
    if (l.length < 2 || !(google || l.map(isGoogles).includes(true))) continue
    const byContent = new Map<number, T[]>()
    let unknown = false
    for (const it of l) if (it.content === undefined) unknown = true; else at(byContent, it.content, () => []).push(it)
    if (unknown) unsettled.push(l)
    for (const g of byContent.values()) if (g.length > 1) { groups.push(g); for (const it of g) groupOf.set(it, g) }
  }

  // An edited copy is told by its name alone, so everything has to speak for it: it has no JSON of its own, there is
  // one photo that it can be of, whatever its kind, and no other copy says it is of that one.
  /**
   * Google saves an edited HEIC or PNG as a JPG, not the other way round. But a photo that is a JPG itself may be the one that was
   * edited, and lack: so the two have to be together wherever either is.
   */
  const inEvery = (e: Known<T>, o: T) => {
    if (!/^\.jpe?g$/i.test(e.ext)) return false
    for (const x of sameAs(e.it).slice(0, ALIKE)) {
      const f = [...stillsOf.get(x)?.entries() ?? []]
      if (f.length !== 1 || !sameAs(o).includes(f[0][1].it) || others(known.get(x)!, f[0][0])) return false
    }
    const word = e.stem.slice(e.stem.lastIndexOf('-')), within = !e.n && NUMBERED.test(e.stem.slice(0, -word.length))
    for (const x of sameAs(o).slice(0, ALIKE)) {
      const k = known.get(x)!, name = within ? k.stem + k.n + word : k.stem + word + k.n, there = (ext: string) => exact.get(key(near(k), k.folder, name + ext))?.it
      const copy = there(e.ext)
      if (!copy || !sameAs(e.it).includes(copy) || (k.ext !== e.ext && there(k.ext))) return false
    }
    return true
  }
  /** Whether there may be originals of an edited copy with other endings. */
  const others = (e: Known<T>, ext: string) => { const [stem, n] = originalName(e); return perhaps(e).some((s) => [...endings.get(key(s, e.folder, stem, n)) ?? []].some((x) => x !== ext)) }
  /** All photos that a copy may be of, when all that there may be are here and each has a JSON file; otherwise null. */
  const possible = (e: Known<T>): T[] | null => {
    const all = new Set<T>()
    for (const x of sameAs(e.it).slice(0, ALIKE)) {
      const found = stillsOf.get(x), k = known.get(x)!, [stem, n] = originalName(k)
      if (!found?.size || perhaps(k).some((s) => [...endings.get(key(s, k.folder, stem, n)) ?? []].some((x) => !found.has(x)))) return null
      for (const o of found.values()) { if (o.many || !hasOwn(o.it)) return null; all.add(sameAs(o.it)[0]) }
    }
    return all.size > 1 ? [...all] : null
  }
  const claimed = new Map<T, T[]>()
  for (const p of edited) {
    if (tired()) yield
    const found = stillsOf.get(p.it)
    if (!found || unsure.has(p.it) || hasOwn(p.it)) continue
    if (found.size > 1) { const all = possible(p); if (all) either.set(p.it, all.map((o) => sameAs(o).slice(0, ALIKE).flatMap((x) => own.get(x) ?? []))); continue }
    const [[ext, o]] = found
    if (ext !== p.ext && !inEvery(p, o.it)) continue
    if (o.many || others(p, ext) || !(google || hasOwn(o.it))) continue
    at(claimed, o.it, () => []).push(p.it)
  }
  for (const [o, l] of claimed) if (l.every((e) => sameAs(e).includes(l[0]))) { editOf.set(o, l[0]); for (const e of l) originalOf.set(e, o) }

  for (const it of videos) {
    if (tired()) yield
    const v = know(it), found = stills(v, v.stem, v.n)
    if (found && (google || [...found.values()].some((o) => hasOwn(o.it))) && !borneOut(beside(v))) live.add(it)
  }

  const count = new Map<string, number>()
  for (const p of all) count.set(p.folder, (count.get(p.folder) ?? 0) + 1)
  const named = (folder: string) => YEAR.test(baseOf(folder).normalize('NFC'))
  const maybe = (folder: string) => !named(folder) && !albums.has(folder) && HAS_YEAR.test(baseOf(folder))
  for (const folder of count.keys()) if (named(folder)) years.add(folder)
  for (const g of groups) {
    const folders = new Set(g.map((it) => known.get(it)!.folder))
    if (folders.size < 2) continue
    let album = false, least = Infinity
    for (const f of folders) { again.add(f); if (named(f)) continue; if (maybe(f)) least = Math.min(least, count.get(f)!); else album = true }
    for (const f of folders) if (maybe(f) && (album || count.get(f)! > least)) years.add(f)
  }

  // What is said of the same photo elsewhere, and of an original, is said of this one too.
  for (const { it } of all) {
    if (tired()) yield
    const l = [...own.get(it) ?? []], from = new Set<T>(sameAs(it).slice(0, ALIKE))
    for (const e of [...from]) { const o = originalOf.get(e); if (o) for (const x of sameAs(o).slice(0, ALIKE)) from.add(x) }
    for (const o of from) if (o !== it) for (const c of own.get(o) ?? []) if (l.length < ALIKE && !l.some((x) => x.json === c.json && x.of === c.of)) l.push({ ...c, mine: false })
    if (l.length) claims.set(it, l)
  }
  return result
}

/** All in one go. */
export function sortGoogle<T extends Found>(photos: readonly T[], jsons: readonly T[], videos: readonly T[], o: SortOptions<T> = {}): Sorted<T> {
  const g = steps(photos, jsons, videos, o)
  for (;;) { const r = g.next(); if (r.done) return r.value }
}
/** The page may well do something else for a moment after so long, in ms. */
const LONG = 40
/** With `pause` now and then, which may throw to call it off. */
export async function sortCalmly<T extends Found>(photos: readonly T[], jsons: readonly T[], videos: readonly T[], o: SortOptions<T>, pause: () => Promise<void>): Promise<Sorted<T>> {
  const g = steps(photos, jsons, videos, o)
  for (let from = performance.now(); ;) {
    const r = g.next()
    if (r.done) return r.value
    if (performance.now() - from > LONG) { await pause(); from = performance.now() }
  }
}
