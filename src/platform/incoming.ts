// Photos on their way into a trip kept in the browser: chosen ones as they are, or those in zips from Google Photos, read
// from the zip one at a time only when they are copied.
import { baseOf, factsOf, folderOf, MAX_JSON, type GoogleFacts } from '../core/google/sidecar'
import { sortGoogle, type Found } from '../core/google/sort'
import { isMediaPath, isVideoPath } from '../core/media'
import { ZipError, openEntry, readZip } from './zip'

export interface Incoming {
  name: string
  size: number
  type: string
  lastModified: number
  open(): Promise<File>
  /** What Google Photos says of it. */
  google?(): Promise<GoogleFacts | null>
  /** Taken when this one turns out to be damaged: the photos it stands in for, and what they were left out as. */
  or?: { photo: Incoming; as: 'edited' | 'twice' }[]
}
export const fromFile = (f: File): Incoming => ({ name: f.name, size: f.size, type: f.type, lastModified: f.lastModified, open: async () => f })

/** What does not come along, by kind. */
export interface LeftOut { videos: number; /** The moving parts of live photos. */ live: number; /** Originals of edited photos. */ edited: number; /** The same photo in another place. */ twice: number; others: number }

export interface ZipFolder { key: string; name: string; photos: number; bytes: number; /** A whole year. */ year: boolean; /** Some of its photos are in another folder too. */ again: boolean }
export interface Zips {
  folders: ZipFolder[]
  /** What could not be read or seems to be missing, in words. */
  problems: string[]
  /** What the trip may be called. */
  name: string | null
  take(folders: readonly string[]): { photos: Incoming[]; left: LeftOut }
}

export const isZipName = (name: string): boolean => /\.zip$/i.test(name)
/** Other archives, which are said to be so rather than left out as "other files". */
const ARCHIVE = /\.(?:tgz|tar|gz|rar|7z)$/i
export const isArchive = (f: { name: string; type?: string }): boolean => isZipName(f.name) || ARCHIVE.test(f.name) || /zip/.test(f.type ?? '')

const TYPE: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', dng: 'image/x-adobe-dng' }
const typeOf = (path: string) => TYPE[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? ''
/** What a computer or phone keeps out of sight: deleted photos and small copies. An album may well start with a dot. */
const OUT_OF_SIGHT = /(?:^|\/)\.(?:trash|thumb|cache|spotlight|fseventsd|temporaryitems|pending-)/i
/** What a Mac puts beside each file, which is no photo. */
const MAC = /(?:^|\/)(?:__MACOSX\/|\._[^/]*$)/
/** Longer ones no download has; they would only take time and memory. */
const MAX_PATH = 1000
/** More folders than anyone can choose from. */
const MAX_FOLDERS = 2000

interface Source extends Found { lastModified: number; open(): Promise<File> }

/** `Goa-20241105T101500Z-1-001.zip` as "Goa"; null for a name that says nothing. */
export function nameFromZip(name: string): string | null {
  const s = name.replace(/\.zip$/i, '').replace(/ ?\(\d+\)$/, '').replace(/-\d{8}T\d{6}Z?(?:-\d+)*$/i, '').replace(/(?:-\d+)*-\d{3}$/, '').replace(/_+/g, ' ').trim()
  return !s || /^(?:takeout|photos?|google (?:photos|fotos)|images?|downloads?|archive|\d[\d -]*)$/i.test(s) ? null : s
}

/** The numbers left out of a row of parts, as in `…-001.zip` and `…-003.zip`. */
function missingParts(names: readonly string[]): string[] {
  const rows = new Map<string, Set<number>>()
  for (const n of names) {
    const m = /^(.*)-(\d{3})(?: ?\(\d+\))?\.zip$/i.exec(n)
    if (m) rows.set(m[1], (rows.get(m[1]) ?? new Set()).add(Number(m[2])))
  }
  return [...rows].flatMap(([row, has]) => {
    // Only Google's own names say for sure that the number is a part's; of others there have to be several near each other.
    const known = [...has], most = Math.max(...known), least = Math.min(...known), sure = /\d{8}T\d{6}Z/i.test(row)
    if (!sure && (has.size < 2 || most > 20)) return []
    const gone = Array.from({ length: most }, (_, i) => i + 1).filter((n) => !has.has(n) && (sure || n > least || least <= 3))
    if (!gone.length) return []
    const some = gone.slice(0, 5).join(', ') + (gone.length > 5 ? ' and more' : '')
    return [`Of "${row}" ${gone.length === 1 ? `part ${some} seems` : `parts ${some} seem`} to be missing.`]
  })
}

const shortened = (name: string) => (name.length > 40 ? `${name.slice(0, 20)}…${name.slice(-12)}` : name)

/** Looks into zips, several parts together, and takes loose files given with them as they are. */
export async function readZips(files: readonly File[]): Promise<Zips> {
  const sources: Source[] = [], problems: string[] = []
  const endless: string[] = []
  let hidden = 0
  for (const f of files) {
    if (!isArchive(f)) { sources.push({ path: f.name, size: f.size, lastModified: f.lastModified, open: async () => f }); continue }
    try {
      const found: Source[] = []
      const long: string[] = []
      let unseen = 0
      await readZip(f, (e) => {
        if (e.path.length > MAX_PATH) { long.push(shortened(baseOf(e.path))); return }
        if (MAC.test(e.path)) return
        if (OUT_OF_SIGHT.test(e.path)) { if (isMediaPath(e.path)) unseen++; return }
        if (isMediaPath(e.path)) {
          if (e.locked) throw new ZipError('locked')
          if (e.method !== 0 && e.method !== 8) throw new ZipError('method')
        }
        if (/(?:^|\/)\.[^/]*$/.test(e.path) && !isMediaPath(e.path)) return // .DS_Store and the like
        found.push({ path: e.path, size: e.size, zip: f, content: e.content, lastModified: e.modified, open: () => openEntry(f, e, typeOf(e.path)) })
      })
      for (const s of found) sources.push(s)
      endless.push(...long)
      hidden += unseen
    } catch (e) {
      problems.push(`${f.name} was left out: ${e instanceof ZipError ? e.message : 'the device did not hand it over'}.`)
    }
  }
  problems.push(...missingParts(files.map((f) => f.name)))
  if (endless.length) problems.push(`${endless.length === 1 ? '1 file was left out, as its name is' : `${endless.length} files were left out, as their names are`} too long: ${endless[0]}${endless.length > 1 ? ` and ${endless.length - 1} more` : ''}.`)
  if (hidden) problems.push(`${hidden === 1 ? '1 photo in a hidden folder, such as a trash folder, was' : `${hidden} photos in hidden folders, such as a trash folder, were`} left out.`)

  interface Group { photos: Source[]; jsons: Source[]; videos: Source[]; others: number }
  const groups = new Map<string, Group>()
  for (const s of sources) {
    const key = folderOf(s.path)
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { photos: [], jsons: [], videos: [], others: 0 }))
    if (isMediaPath(s.path)) g.photos.push(s)
    else if (isVideoPath(s.path)) g.videos.push(s)
    else if (!/\.json$/i.test(s.path)) g.others++
    else if (s.size <= MAX_JSON) g.jsons.push(s)
  }

  const sorted = (some: readonly Group[]) => sortGoogle(some.flatMap((g) => g.photos), some.flatMap((g) => g.jsons), some.flatMap((g) => g.videos), { google: true })
  const { jsonOf, years, again, insteadOf: elsewhere } = sorted([...groups.values()])
  function take(keys: readonly string[]): ReturnType<Zips['take']> {
    const some = keys.flatMap((k) => groups.get(k) ?? []), { insteadOf, live } = sorted(some) // only a photo that comes along stands in for another
    const left: LeftOut = { videos: 0, live: 0, edited: 0, twice: 0, others: 0 }
    for (const g of some) { left.others += g.others; for (const v of g.videos) if (live.has(v)) left.live++; else left.videos++ }
    const photos: Incoming[] = [], made = new Map<Source, Incoming>()
    for (const g of some) for (const p of g.photos) {
      // What is known of a photo may lie in a folder that does not come along.
      made.set(p, { name: baseOf(p.path), size: p.size, type: typeOf(p.path), lastModified: p.lastModified, open: p.open, google: () => factsOf(jsonOf.get(p) ?? [], async (j) => (await j.open()).text()) })
    }
    for (const [p, photo] of made) {
      const first = insteadOf.get(p)
      if (!first) { photos.push(photo); continue }
      left[first.as]++
      let { by } = first
      for (let next = insteadOf.get(by); next; next = insteadOf.get(by)) by = next.by
      const of = made.get(by)!;
      (of.or ??= []).push({ photo, as: first.as })
    }
    return { photos, left }
  }

  const loose = files.map((f) => nameFromZip(f.name)).find((n) => n !== null) ?? null
  /** Used when its folder is: nothing in the same folder stands in for it. */
  const used = (p: Source) => { const by = elsewhere.get(p)?.by; return !by || folderOf(by.path) !== folderOf(p.path) }
  let folders = [...groups].flatMap(([key, g]): ZipFolder[] => {
    const photos = g.photos.filter(used)
    return photos.length ? [{ key, name: baseOf(key), photos: photos.length, bytes: photos.reduce((n, p) => n + p.size, 0), year: years.has(key), again: again.has(key) }] : []
  })
    .sort((a, b) => Number(a.year) - Number(b.year) || a.name.localeCompare(b.name))
  if (folders.length > MAX_FOLDERS) { problems.push(`There are photos in ${folders.length} folders, too many to choose from: unpack it and open the folder.`); folders = [] }
  if (folders.every((f) => f.year)) for (const f of folders) f.year = false
  const albums = folders.filter((f) => !f.year)
  return { folders, problems, name: albums.length === 1 ? (albums[0].name && !/^(?:takeout|photos?|google (?:photos|fotos))$/i.test(albums[0].name) ? albums[0].name : loose) : null, take }
}
