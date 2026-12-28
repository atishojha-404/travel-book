// What belongs together among the files of downloads from Google Photos: a photo and its JSON file, an original and its
// edited copy, a live photo and its video, one photo that came twice. Several downloads may lie together and have the
// same names in them (two people's iPhones both have an IMG_0001), so a file is known by where it came from, and two
// photos are one only when they hold the same. Everything here takes time in proportion to the number of files.
import { kindFromPath } from '../media'
import { baseOf, folderOf, folderPlace, nameParts, type Match } from './sidecar'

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
/** So many files that differ only in case, or that a photo may get its facts from, are looked at. */
const VARIANTS = 8, TRIES = 30
/** `beach(1)` as `beach` and `(1)`. */
const NUMBERED = /^([^]*?)(\(\d+\))$/

export interface Sorted<T> {
  /** The JSON files that may be of a photo, the likeliest first: its own, then those of the same photo elsewhere. */
  jsonOf: Map<T, Match<T>[]>
  /** The file that stands in for a photo: its edited copy, or the same one in another place. That may have one itself. */
  insteadOf: Map<T, { by: T; as: 'edited' | 'twice' }>
  /** Videos that are the moving part of a photo. */
  live: Set<T>
  /** Folders (see `folderOf`) that hold a whole year. */
  years: Set<string>
  /** Folders with photos that were seen in another folder too. */
  again: Set<string>
  /** With `isIts`: the JSON files it was asked about. */
  relied: Set<T>
  /** Photos of one name and size that may be the same, of which `content` is not known. */
  unsettled: T[][]
}

/** One file, or that there are several that differ. */
interface One<T> { it: T; many: boolean }
const differ = (a: Found, b: Found) => a !== b && (a.content === undefined || a.content !== b.content || a.size !== b.size)
function add<K, T extends Found>(m: Map<K, One<T>>, k: K, it: T): void {
  const o = m.get(k)
  if (!o) m.set(k, { it, many: false })
  else if (!o.many && differ(o.it, it)) o.many = true
}

/** The photos whose names begin alike, and whether these are more than one name with numbers. */
interface Claims { name: string; names: Set<string>; mixed: boolean }

interface Known<T> { it: T; folder: string; base: string; stem: string; ext: string; n: string; /** The nearest first: its zip or Takeout folder, its download, anything. */ scopes: string[]; stamp: string | null }

/**
 * `google`: the files are known to come from Google Photos, so names alone say what an edited copy or a live photo's
 * video is; otherwise a JSON file has to bear it out: one with the
 * whole name or, where it can be read, one that `isIts` says is Google's and the photo's.
 */
export function sortGoogle<T extends Found>(photos: readonly T[], jsons: readonly T[], videos: readonly T[], { google = false, isIts }: { google?: boolean; isIts?(m: Match<T>): boolean } = {}): Sorted<T> {
  const out: Sorted<T> = { jsonOf: new Map(), insteadOf: new Map(), live: new Set(), years: new Set(), again: new Set(), relied: new Set(), unsettled: [] }
  if (!google && !jsons.length) return out

  const zips = new Map<object, number>()
  const know = (it: T): Known<T> => {
    const zip = it.zip ? zips.get(it.zip) ?? zips.set(it.zip, zips.size + 1).size : 0
    const root = folderPlace(it.path), last = root === '' ? it.zip?.name ?? '' : root.slice(root.lastIndexOf('/') + 1)
    const mark = STAMP.exec(last)?.[1] ?? null
    // A zip's own name says when all of it was made; the name of a folder, only what that folder is.
    const stamp = mark === null ? null : `${root === '' ? '' : `${zip}|${root.slice(0, root.length - last.length)}`}|${mark}`
    const own = `${zip}|${root}`
    return { it, folder: folderOf(it.path), ...nameParts(it.path), scopes: [`o${own}`, ...(stamp === null ? [] : [`d${stamp}`]), 'a'], stamp }
  }
  const all = photos.map(know), known = new Map(all.map((k) => [k.it, k]))
  const key = (...parts: string[]) => parts.join('\n')

  const exact = new Map<string, One<T>>()
  const stems = new Map<string, Map<string, One<T>>>()
  for (const p of all) for (const s of p.scopes) {
    add(exact, key(s, p.folder, p.base), p.it)
    const k = key(s, p.folder, p.stem, p.n), kinds = stems.get(k) ?? new Map<string, One<T>>()
    stems.set(k, kinds)
    add(kinds, p.ext, p.it)
  }

  /** Bodies of JSON names, by folder, that may be a part of a photo's name only; and the photos they may be of. */
  const shared = new Map<string, Claims | null>()
  const index = new Map<string, Map<string, One<T>>>(), stampOf = new Map<T, string | null>()
  const albums = new Set<string>()
  for (const it of jsons) {
    const j = know(it), m = /^([^]*?)(\(\d+\))?\.json$/i.exec(j.base)
    if (!m) continue
    stampOf.set(it, j.stamp)
    shared.set(key(j.folder, m[1].toLowerCase()), null)
    for (const s of j.scopes) {
      const k = key(s, j.folder, m[1].toLowerCase(), m[2] ?? ''), cases = index.get(k) ?? new Map<string, One<T>>()
      index.set(k, cases)
      add(cases, m[1], it)
    }
    // metadata.json, in the person's language: an album's
    if (m[1].length < CUT && !m[1].includes('.') && !stems.has(key('a', j.folder, m[1], m[2] ?? ''))) albums.add(j.folder)
  }

  const edited = (stem: string) => { const dash = stem.lastIndexOf('-'); return dash > 0 && EDITED.has(stem.slice(dash + 1).toLowerCase()) }
  /** All parts of a photo's name that a JSON file's name may have been cut to, but for the usual ones with the ending. */
  const cuts = (p: Known<T>): string[] => {
    const name = p.stem + p.ext, all = [p.stem]
    for (let to = Math.min(CUT_MOST, name.length - 1); to >= CUT; to--) if (to !== p.stem.length) all.push(name.slice(0, to))
    return all
  }
  for (const p of all) if (!edited(p.stem)) for (const cut of cuts(p)) {
    const k = key(p.folder, cut.toLowerCase()), was = shared.get(k), name = (p.stem + p.ext).toLowerCase()
    if (was === undefined) continue
    if (was === null) { shared.set(k, { name, names: new Set([p.base]), mixed: false }); continue }
    if (was.name !== name) was.mixed = true
    if (was.names.size <= TRIES) was.names.add(p.base)
  }

  function matchesOf(p: Known<T>): Match<T>[] {
    const names: [string, string][] = p.n ? [[p.stem + p.ext, p.n], [p.stem + p.n + p.ext, '']] : [[p.stem + p.ext, '']]
    const found: Match<T>[] = []
    for (const s of p.scopes) {
      if (exact.get(key(s, p.folder, p.base))?.many) return found // which of them a file here is of, nobody can say
      /** Whether there is one of that very name; then there is no looking further away. */
      const look = (body: string, n: string, sure: boolean): boolean => {
        const cases = index.get(key(s, p.folder, body.toLowerCase(), n))
        if (!cases) return false
        // Where names of several photos were cut alike, Google's numbers tell those apart, and not the photos of one name.
        const claims = sure ? null : shared.get(key(p.folder, body.toLowerCase()))
        if (claims?.mixed && (p.n || claims.names.size > TRIES)) return false
        const put = (o: One<T>, sure: boolean, strict = false) => {
          const theirs = stampOf.get(o.it)
          if (o.many || (s === 'a' && p.stamp && theirs && theirs !== p.stamp)) return // of another download, surely
          if (!found.some((f) => f.json === o.it)) found.push({ json: o.it, of: p.it.path, sure, ...(strict ? { strict } : {}), ...(claims?.mixed ? { rivals: claims.names } : {}) })
        }
        const mine = cases.get(body)
        if (mine) { put(mine, sure); return true }
        // Of one that differs in upper and lower case the photo itself may be in another part: the title has to tell.
        if (cases.size <= VARIANTS) for (const o of cases.values()) put(o, false, true)
        return false
      }
      let any = false
      for (const [name, n] of names) for (let to = ADDED.length; to >= 0; to--) if (look(name + ADDED.slice(0, to), n, true)) any = true
      // A numbered photo's own number is never cut away: without it the file is of the one that has none.
      for (const [name, n] of names) for (let to = Math.min(CUT_MOST, name.length - 1), least = n === p.n ? CUT : Math.max(CUT, (p.stem + p.n).length); to >= least; to--) look(name.slice(0, to), n, false)
      look(p.stem, p.n, false)
      if (p.n) look(p.stem + p.n, '', false)
      if (any) break
    }
    return found
  }
  const own = new Map<T, Match<T>[]>()
  for (const p of all) { const m = matchesOf(p); if (m.length) own.set(p.it, m) }
  /** Whether a file has a JSON of Google's that is surely its own. */
  const bornOut = (matches: readonly Match<T>[] | undefined): boolean => {
    if (!isIts) return !!matches?.some((m) => m.sure)
    for (const m of matches ?? []) out.relied.add(m.json)
    return !!matches?.some(isIts)
  }

  /** The photos of a name without its ending in the same download (or zip), by their endings. */
  const stills = (p: Known<T>, stem: string, n = p.n) => stems.get(key(p.scopes[p.scopes.length - 2], p.folder, stem, n))
  const originalOf = new Map<T, T>()
  for (const p of all) {
    if (!edited(p.stem)) continue
    // The number is at the end, as Google gives it; or before the word, as of a photo that is itself called `beach(1)`.
    const rest = p.stem.slice(0, p.stem.lastIndexOf('-')), inner = p.n ? null : NUMBERED.exec(rest), stem = inner?.[1] ?? rest, n = inner?.[2] ?? p.n
    const found = stills(p, stem, n)
    if (!found) continue
    // `IMG_1-edited.JPG` is of `IMG_1.JPG` and not of `IMG_1.jpg`; but a HEIC may have become a JPG, if there is no such JPG anywhere.
    const others = kindFromPath(p.it.path) === 'jpg' && !stems.get(key('a', p.folder, stem, n))?.has(p.ext) ? [...found.values()].filter((o) => kindFromPath(o.it.path) !== 'jpg') : []
    const o = found.get(p.ext) ?? (others.length === 1 ? others[0] : undefined)
    if (!o || o.many || bornOut(own.get(p.it)) || !(google || bornOut(own.get(o.it)))) continue
    out.insteadOf.set(o.it, { by: p.it, as: 'edited' })
    originalOf.set(p.it, o.it)
  }
  for (const it of videos) {
    const v = know(it), found = stills(v, v.stem)
    if (found && (google || [...found.values()].some((o) => bornOut(own.get(o.it)))) && !bornOut(matchesOf(v))) out.live.add(it)
  }

  // The same photo in several places.
  const namesakes = new Map<string, T[]>()
  for (const p of all) if (p.it.size) { const k = key(p.base, String(p.it.size)), l = namesakes.get(k); if (l) l.push(p.it); else namesakes.set(k, [p.it]) }
  const groups: T[][] = []
  /** An edited copy has no JSON: its original's says as much of it. */
  const isGoogles = (it: T) => { const from = originalOf.get(it); return bornOut(own.get(it)) || (from !== undefined && bornOut(own.get(from))) }
  for (const l of namesakes.values()) {
    if (l.length < 2 || !(google || l.map(isGoogles).includes(true))) continue
    const byContent = new Map<number, T[]>(), unknown: T[] = []
    for (const it of l) {
      if (it.content === undefined) { unknown.push(it); continue }
      const g = byContent.get(it.content); if (g) g.push(it); else byContent.set(it.content, [it])
    }
    if (unknown.length) out.unsettled.push(l)
    for (const g of byContent.values()) if (g.length > 1) groups.push(g)
  }

  const count = new Map<string, number>()
  for (const p of all) count.set(p.folder, (count.get(p.folder) ?? 0) + 1)
  const named = (folder: string) => YEAR.test(baseOf(folder).normalize('NFC'))
  const maybe = (folder: string) => !named(folder) && !albums.has(folder) && HAS_YEAR.test(baseOf(folder))
  for (const folder of count.keys()) if (named(folder)) out.years.add(folder)
  for (const g of groups) {
    const folders = new Set(g.map((it) => known.get(it)!.folder))
    if (folders.size < 2) continue
    let album = false, least = Infinity
    for (const f of folders) { out.again.add(f); if (named(f)) continue; if (maybe(f)) least = Math.min(least, count.get(f)!); else album = true }
    for (const f of folders) if (maybe(f) && (album || count.get(f)! > least)) out.years.add(f)
  }
  for (const g of groups) {
    const first = g.find((it) => !out.years.has(known.get(it)!.folder)) ?? g[0]
    for (const it of g) if (it !== first && !out.insteadOf.has(it)) out.insteadOf.set(it, { by: first, as: 'twice' })
  }

  // A photo without a JSON of its own has the facts of the same one elsewhere, or of its original.
  const last = new Map<T, T>()
  const lastOf = (it: T): T => {
    const way: T[] = []
    let at = it
    for (let next = out.insteadOf.get(at); !last.has(at) && next; next = out.insteadOf.get(at)) { way.push(at); at = next.by }
    const end = last.get(at) ?? at
    for (const w of way) last.set(w, end)
    return end
  }
  const together = new Map<T, Match<T>[]>()
  for (const { it } of all) {
    const m = own.get(it), end = lastOf(it), l = together.get(end)
    if (!m) continue
    if (!l) together.set(end, m.slice(0, TRIES)); else if (l.length < TRIES) l.push(...m)
  }
  for (const { it } of all) {
    const mine = own.get(it) ?? [], theirs = together.get(lastOf(it)) ?? []
    const both = theirs.length ? [...mine, ...theirs.filter((m) => !mine.includes(m))] : mine
    if (both.length) out.jsonOf.set(it, both)
  }
  return out
}
