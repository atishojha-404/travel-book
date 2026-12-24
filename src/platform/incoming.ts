// Photos on their way into a trip kept in the browser: chosen ones as they are, or those in zips from Google Photos, read
// from the zip one at a time only when they are copied.
import { factsOf, folderOf, MAX_JSON, sortGoogle, type GoogleFacts } from '../core/google/sidecar'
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
}
export const fromFile = (f: File): Incoming => ({ name: f.name, size: f.size, type: f.type, lastModified: f.lastModified, open: async () => f })

/** What does not come along, by kind. */
export interface LeftOut { videos: number; /** The moving parts of live photos. */ live: number; /** Originals of edited photos. */ edited: number; /** The same photo in another folder. */ twice: number; others: number }

export interface ZipFolder { key: string; name: string; photos: number; bytes: number; /** A whole year, beside albums whose photos are in it too. */ year: boolean }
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
const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

interface Source { path: string; size: number; lastModified: number; open(): Promise<File> }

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
    const gone = Array.from({ length: Math.max(...has) }, (_, i) => i + 1).filter((n) => !has.has(n))
    if (!gone.length) return []
    const some = gone.slice(0, 5).join(', ') + (gone.length > 5 ? ' and more' : '')
    return [`Of "${row}" ${gone.length === 1 ? `part ${some} seems` : `parts ${some} seem`} to be missing.`]
  })
}

/** Looks into zips, several parts together, and takes loose files given with them as they are. */
export async function readZips(files: readonly File[]): Promise<Zips> {
  const sources: Source[] = [], problems: string[] = []
  for (const f of files) {
    if (!isArchive(f)) { sources.push({ path: f.name, size: f.size, lastModified: f.lastModified, open: async () => f }); continue }
    try {
      const found: Source[] = []
      await readZip(f, (e) => {
        if (/(^|\/)(?:__MACOSX\/|\.)/.test(e.path)) return // what a Mac puts in, and hidden files
        if (isMediaPath(e.path)) {
          if (e.locked) throw new ZipError('locked')
          if (e.method !== 0 && e.method !== 8) throw new ZipError('method')
        }
        found.push({ path: e.path, size: e.size, lastModified: e.modified, open: () => openEntry(f, e, typeOf(e.path)) })
      })
      for (const s of found) sources.push(s)
    } catch (e) {
      problems.push(`${f.name} was left out: ${e instanceof ZipError ? e.message : 'the device did not hand it over'}.`)
    }
  }
  problems.push(...missingParts(files.map((f) => f.name)))

  interface Group { photos: Source[]; jsons: Source[]; videos: string[]; others: number }
  const groups = new Map<string, Group>()
  for (const s of sources) {
    const key = folderOf(s.path)
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { photos: [], jsons: [], videos: [], others: 0 }))
    if (isMediaPath(s.path)) g.photos.push(s)
    else if (isVideoPath(s.path)) g.videos.push(s.path)
    else if (!/\.json$/i.test(s.path)) g.others++
    else if (s.size <= MAX_JSON) g.jsons.push(s)
  }

  function take(keys: readonly string[]): ReturnType<Zips['take']> & { years: Set<string> } {
    const some = keys.flatMap((k) => groups.get(k) ?? [])
    const photos = some.flatMap((g) => g.photos), jsons = new Map<string, Source[]>()
    for (const g of some) for (const j of g.jsons) jsons.set(j.path, [...(jsons.get(j.path) ?? []), j])
    const { jsonOf, insteadOf, live, years } = sortGoogle(photos, [...jsons.keys()], some.flatMap((g) => g.videos), true)
    const left: LeftOut = { videos: 0, live: 0, edited: 0, twice: 0, others: 0 }
    for (const g of some) { left.others += g.others; for (const v of g.videos) if (live.has(v)) left.live++; else left.videos++ }
    /** The files of one path may come from two zips; each is tried. */
    const facts = async (path: string) => {
      for (const m of jsonOf.get(path) ?? []) for (const j of jsons.get(m.path) ?? []) {
        const got = await factsOf([m], async () => (await j.open()).text())
        if (got) return got
      }
      return null
    }
    const out: Incoming[] = []
    for (const p of photos) {
      const other = insteadOf.get(p.path)
      if (other !== undefined) { if (folderOf(other) === folderOf(p.path)) left.edited++; else left.twice++; continue }
      out.push({ name: baseOf(p.path), size: p.size, type: typeOf(p.path), lastModified: p.lastModified, open: p.open, google: () => facts(p.path) })
    }
    return { photos: out, left, years }
  }

  const loose = files.map((f) => nameFromZip(f.name)).find((n) => n !== null) ?? null
  const folders = [...groups.keys()].flatMap((key): ZipFolder[] => {
    const { photos, years } = take([key])
    return photos.length ? [{ key, name: baseOf(key), photos: photos.length, bytes: photos.reduce((n, p) => n + p.size, 0), year: years.size > 0 }] : []
  }).sort((a, b) => Number(a.year) - Number(b.year) || a.name.localeCompare(b.name))
  if (folders.every((f) => f.year)) for (const f of folders) f.year = false
  const albums = folders.filter((f) => !f.year)
  return { folders, problems, name: albums.length === 1 ? (albums[0].name && !/^(?:takeout|photos?|google (?:photos|fotos))$/i.test(albums[0].name) ? albums[0].name : loose) : null, take }
}
