// Photos on their way into a trip kept in the browser: chosen ones as they are, or those in zips from Google Photos, read
// from the zip one at a time only when they are copied.
import { factsOf, factsOfAll } from '../core/google/evidence'
import { baseOf, folderOf, MAX_JSON, readSidecar, type GoogleFacts } from '../core/google/sidecar'
import { sortCalmly, type Found, type StandIns } from '../core/google/sort'
import { isMediaPath, isVideoPath } from '../core/media'
import { breathe } from './breathe'
import type { DeviceTrip } from './trips'
import { ZipError, openEntry, readZip, tooLarge } from './zip'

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
  /** Where in which zip it was, so that a part that comes later can be told to belong to it. */
  from?: Origin
}
export interface Origin { zip: string; path: string; content?: number; /** For an edited copy: the original that was left out for it. */ of?: Place }
export interface Place { path: string; size: number; content?: number }
export const fromFile = (f: File): Incoming => ({ name: f.name, size: f.size, type: f.type, lastModified: f.lastModified, open: async () => f })

const EXT_OF: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/heif': 'heic', 'image/x-adobe-dng': 'dng' }
/** The name to keep a file under: never hidden, and with an ending the app knows when its type tells one. */
export function nameOf(f: Pick<Incoming, 'name' | 'type'>): string {
  const name = f.name.replace(/[/\\]/g, '-').replace(/^\.+/, '') || 'photo'
  const ext = EXT_OF[f.type]
  return ext && !isMediaPath(name) && !isVideoPath(name) ? `${name}.${ext}` : name
}

/** What does not come along, by kind; and the names of those someone may miss. */
export interface LeftOut {
  videos: number
  /** The moving parts of live photos. */
  live: number
  /** Originals of edited photos. */
  edited: number
  /** The same photo in another place. */
  twice: number
  /** Pictures of a kind the app cannot read. */
  pictures: number
  /** Zips inside a zip. */
  zips: number
  others: number
  names: { videos: string[]; pictures: string[]; zips: string[]; others: string[] }
}
const nothing = (): LeftOut => ({ videos: 0, live: 0, edited: 0, twice: 0, pictures: 0, zips: 0, others: 0, names: { videos: [], pictures: [], zips: [], others: [] } })
type Kind = keyof LeftOut['names']
const PICTURE = /\.(?:webp|gif|avif|jxl|bmp|tiff?|svg|psd|raw|cr[23w]|nef|nrw|arw|sr[f2w]|raf|orf|rw[2l]|pef|3fr|iiq|x3f|insp|jfif|jp2|mpo)$/i
const VIDEO = /\.(?:webm|mkv|avi|3gp|3g2|mts|m2ts|mpe?g|wmv|insv|mp|mv)$/i
const kindOf = (f: { name: string; type?: string }): Kind =>
  isVideoPath(f.name) || VIDEO.test(f.name) || f.type?.startsWith('video/') ? 'videos' : isArchive(f) ? 'zips' : PICTURE.test(f.name) || f.type?.startsWith('image/') ? 'pictures' : 'others'
/** As many names as are ever told, and one to know that there are more. */
const NAMES = 9
function leaveOut(left: LeftOut, kind: Kind, name: string, tell = true): void {
  left[kind]++
  if (tell && left.names[kind].length < NAMES) left.names[kind].push(name)
}

/** Of loose files, which are photos; the rest is left out by name. */
export function usable(files: readonly File[]): { photos: File[]; left: LeftOut } {
  const left = nothing(), photos: File[] = []
  for (const f of files) if (isMediaPath(nameOf(f))) photos.push(f); else leaveOut(left, kindOf(f), f.name)
  return { photos, left }
}

export interface ZipFolder { key: string; name: string; photos: number; bytes: number; /** A whole year. */ year: boolean; /** Some of its photos are in another folder too. */ again: boolean }
/** What comes out of the zips for a trip. */
export interface Taken {
  photos: Incoming[]
  left: LeftOut
  /** The zips it comes from, by name. */
  zips: string[]
  /** For photos the trip has already: what the zips say of them, and copies edited in Google Photos that came now. */
  tells: { relPath: string; google(): Promise<GoogleFacts | null> }[]
  pairs: { relPath: string; by: Incoming | string }[]
  /** Left out because the trip has their edited copy. */
  given: Incoming[]
}
export interface Zips {
  folders: ZipFolder[]
  /** What could not be read or seems to be missing, in words. */
  problems: string[]
  /** What else is in the zips that the app cannot use, where it is in a folder that is not offered. */
  notes: string[]
  /** Said when there are no photos in them. */
  none: string
  /** A good part, only that it has no photos of its own. */
  onlyFacts: boolean
  /** Whether a part seems to be missing. */
  parts: boolean
  /** Whether there was a zip among the files, rather than only loose ones. */
  zipped: boolean
  /** What the trip may be called. */
  name: string | null
  take(folders: readonly string[]): Taken
}

export const isZipName = (name: string): boolean => /\.zip$/i.test(name)
/** Other archives, which are said to be so rather than left out as "other files". */
const ARCHIVE = /\.(?:tgz|tar|gz|rar|7z)$/i
export const isArchive = (f: { name: string; type?: string }): boolean => isZipName(f.name) || ARCHIVE.test(f.name) || /zip/.test(f.type ?? '')

const TYPE: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', dng: 'image/x-adobe-dng' }
export const typeOf = (path: string) => TYPE[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? ''
/** What a computer or phone keeps out of sight: deleted photos and small copies. An album may well start with a dot. */
const OUT_OF_SIGHT = /(?:^|\/)\.(?:trash|thumb|cache|spotlight|fseventsd|temporaryitems|pending-)/i
/** What a Mac puts beside each file, which is no photo. */
const MAC = /(?:^|\/)(?:__MACOSX\/|\._[^/]*$)/
/** Longer ones no download has; they would only take time and memory. */
const MAX_PATH = 1000
/** More folders than anyone can choose from. */
const MAX_FOLDERS = 2000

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

const several = (names: readonly string[], of: number) => `${names.slice(0, 3).join(', ')}${of > 3 ? ` and ${of - 3} more` : ''}`
const WHAT: Record<Exclude<Kind, 'others'>, [string, string]> = { pictures: ['picture of another kind', 'pictures of another kind'], videos: ['video', 'videos'], zips: ['zip', 'zips'] }
const KINDS = ['pictures', 'videos', 'zips'] as const
export const NO_PHOTOS = 'There are no photos in it that the app can use (JPG, PNG, HEIC or DNG).'
/** So many folders without a photo are named. */
const FOLDERS = 5

interface Source extends Found { lastModified: number; open(): Promise<File>; /** One the trip has already, under this name. */ here?: string; google?: GoogleFacts; standIn?: string }
const contentOf = (p: Source) => (p.content !== undefined ? { content: p.content } : {})
const placeOf = (p: Source): Place => ({ path: p.path, size: p.size, ...contentOf(p) })
interface Group { photos: Source[]; jsons: Source[]; videos: Source[]; left: LeftOut }

interface ReadOptions { /** The trip that they are added to. */ trip?: Pick<DeviceTrip, 'photos' | 'zips'> | null; signal?: AbortSignal }
/** Looks into zips, several parts together, and takes loose files given with them as they are. Throws an AbortError when called off. */
export async function readZips(files: readonly File[], { trip, signal }: ReadOptions = {}): Promise<Zips> {
  const pause = () => breathe(signal)
  const sources: Source[] = [], problems: string[] = [], used: string[] = []
  /** Files with endless names, and files that say they are too large, by the first few names. */
  const endless = { n: 0, name: '' }, huge = { n: 0, name: '' }
  let hidden = 0
  for (const f of files) {
    await pause()
    if (!isArchive(f)) { sources.push({ path: f.name, size: f.size, lastModified: f.lastModified, open: async () => f }); continue }
    try {
      const found: Source[] = [], long = { ...endless }, big = { ...huge }
      let unseen = 0
      await readZip(f, (e) => {
        if (e.path.length > MAX_PATH) { if (!long.n++) long.name = shortened(baseOf(e.path)); return }
        if (MAC.test(e.path)) return
        if (OUT_OF_SIGHT.test(e.path)) { if (isMediaPath(e.path)) unseen++; return }
        if (isMediaPath(e.path)) {
          if (e.locked) throw new ZipError('locked')
          if (e.method !== 0 && e.method !== 8) throw new ZipError('method')
          if (tooLarge(e)) { if (!big.n++) big.name = shortened(baseOf(e.path)); return }
        }
        if (/(?:^|\/)\.[^/]*$/.test(e.path) && !isMediaPath(e.path)) return // .DS_Store and the like
        found.push({ path: e.path, size: e.size, zip: f, content: e.content, lastModified: e.modified, open: () => openEntry(f, e, typeOf(e.path)) })
      }, pause)
      for (const s of found) sources.push(s)
      Object.assign(endless, long); Object.assign(huge, big)
      hidden += unseen
      used.push(f.name)
    } catch (e) {
      if (signal?.aborted) throw e
      problems.push(`${f.name} was left out: ${e instanceof ZipError ? e.message : 'the device did not hand it over'}.`)
    }
  }
  const missing = missingParts([...files.map((f) => f.name), ...trip?.zips ?? []])
  problems.push(...missing)
  const more = (n: number) => (n > 1 ? ` and ${n - 1} more` : '')
  if (endless.n) problems.push(`${endless.n === 1 ? '1 file was left out, as its name is' : `${endless.n} files were left out, as their names are`} too long: ${endless.name}${more(endless.n)}.`)
  if (huge.n) problems.push(`${huge.n === 1 ? '1 file was left out, as it is' : `${huge.n} files were left out, as they are`} far larger than a photo: ${huge.name}${more(huge.n)}.`)
  if (hidden) problems.push(`${hidden === 1 ? '1 photo in a hidden folder, such as a trash folder, was' : `${hidden} photos in hidden folders, such as a trash folder, were`} left out.`)

  const groups = new Map<string, Group>(), photos: Source[] = [], jsons: Source[] = [], videos: Source[] = []
  for (const [i, s] of sources.entries()) {
    if (i % 5000 === 4999) await pause()
    const key = folderOf(s.path)
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { photos: [], jsons: [], videos: [], left: nothing() }))
    if (isMediaPath(s.path)) { g.photos.push(s); photos.push(s) }
    else if (isVideoPath(s.path)) { g.videos.push(s); videos.push(s) }
    else if (/\.json$/i.test(s.path)) { if (s.size <= MAX_JSON) { g.jsons.push(s); jsons.push(s) } }
    else { const name = baseOf(s.path), kind = kindOf({ name }); leaveOut(g.left, kind, name, kind !== 'others') }
  }
  // Photos of the trip that came in a zip lie where they lay: a JSON file or an edited copy that comes now may be of them.
  const old: Source[] = [], zipOf = new Map<number, { name: string }>()
  for (const p of trip?.photos ?? []) {
    if (!p.from) continue
    const { zip, path, content, of } = p.from, away = async () => { throw new Error('it is not at hand') }
    let z = zipOf.get(zip)
    if (!z) zipOf.set(zip, (z = { name: trip!.zips?.[zip] ?? '' }))
    old.push({ path, size: p.size, zip: z, ...(content !== undefined ? { content } : {}), lastModified: p.lastModified, here: p.relPath, google: p.google, standIn: p.standIn, open: away })
    // What is said of an original goes for its copy, though the original is not here.
    if (of) old.push({ ...of, zip: z, lastModified: 0, open: away })
  }

  const titles = new Map<Source, { title: string | null } | null>(), textOf = async (j: Source) => (await j.open()).text()
  const sort = () => sortCalmly([...photos, ...old], jsons, videos, { google: true, read: (j) => titles.get(j) }, pause)
  let sorted = await sort()
  while (sorted.unread.size) {
    for (const j of sorted.unread) { titles.set(j, readSidecar(await textOf(j).catch(() => ''))); if (signal?.aborted) await pause() }
    sorted = await sort()
  }
  const { claims, either, years, again, live, sameAs, editsOf } = sorted
  /** What was said of an original that is here goes for its edited copy too. */
  const saidBefore = new Map<Source, GoogleFacts>()
  for (const p of old) if (p.google) for (const e of editsOf(p)) saidBefore.set(e, p.google)
  const factsFor = (p: Source) => { const l = claims.get(p) ?? [], any = either.get(p) ?? []; return async () => await factsOf(l, textOf) ?? await factsOfAll(any, textOf) ?? saidBefore.get(p) ?? null }

  /** Photos of the trip that something is said of which is not known yet. */
  const tells: Taken['tells'] = []
  for (const p of old) {
    if (p.here === undefined || !(claims.get(p)?.length || either.has(p)) || (p.google?.utc !== undefined && p.google.gps)) continue
    if (signal?.aborted) await pause()
    const said = await factsFor(p)()
    if (said && ((said.utc !== undefined && p.google?.utc === undefined) || (said.gps && !p.google?.gps))) tells.push({ relPath: p.here, google: async () => said })
  }

  // Counted once a folder: what is there twice, or edited, in the same folder is one photo.
  const inFolder = new Map<string, { photos: number; bytes: number }>(), counted = new Map<readonly Source[], Set<string>>()
  for (const [i, p] of photos.entries()) {
    if (i % 5000 === 4999) await pause()
    const key = folderOf(p.path), all = sameAs(p)
    if (all.length > 1) {
      const seen = counted.get(all) ?? new Set<string>()
      if (seen.has(key)) continue
      counted.set(all, seen.add(key))
    }
    if (editsOf(p).some((e) => !e.here && folderOf(e.path) === key)) continue
    const n = inFolder.get(key) ?? { photos: 0, bytes: 0 }
    n.photos++; n.bytes += p.size
    inFolder.set(key, n)
  }
  let folders = [...inFolder].map(([key, n]): ZipFolder => ({ key, name: baseOf(key), ...n, year: years.has(key), again: again.has(key) }))
    .sort((a, b) => Number(a.year) - Number(b.year) || a.name.localeCompare(b.name))
  if (folders.length > MAX_FOLDERS) { problems.push(`There are photos in ${folders.length} folders, too many to choose from: unpack it and open the folder.`); folders = [] }
  if (folders.every((f) => f.year)) for (const f of folders) f.year = false

  // Folders with nothing to choose are not offered, so what is in them is told here.
  const offered = new Set(folders.map((f) => f.key)), idle = [...groups].filter(([key]) => !offered.has(key)).map(([key, g]) => {
    const left = { ...g.left, names: { ...g.left.names, videos: [...g.left.names.videos] } }
    for (const v of g.videos) if (!live.has(v)) leaveOut(left, 'videos', baseOf(v.path))
    return { name: baseOf(key), left }
  }), telling = idle.filter(({ left }) => KINDS.some((k) => left[k]))
  const notes: string[] = []
  if (telling.length) {
    const what = (left: LeftOut) => KINDS.filter((k) => left[k]).map((k) => `${left[k]} ${WHAT[k][left[k] === 1 ? 0 : 1]}: ${several(left.names[k], left[k])}`).join('; ')
    const loose = telling.find((t) => !t.name), dirs = telling.filter((t) => t !== loose)
    const say = [
      ...(loose ? [`The app cannot use ${what(loose.left)}.`] : []),
      ...(dirs.length ? [`The app cannot use what is in ${dirs.slice(0, FOLDERS).map(({ name, left }) => `"${name}" (${what(left)})`).join(', ')}${dirs.length > FOLDERS ? ` and ${dirs.length - FOLDERS} more folders` : ''}.`] : []),
    ]
    notes.push(`${say.join(' ')}${telling.some(({ left }) => left.zips) ? ' Unpack a zip that is inside another, or choose it by itself.' : ''}`)
  }

  function take(keys: readonly string[]): Taken {
    const some = keys.flatMap((k) => (offered.has(k) ? groups.get(k) ?? [] : [])), wanted = new Set(some.flatMap((g) => g.photos))
    const left = nothing(), insteadOf: StandIns<Source> = sorted.standIns((p) => wanted.has(p)) // only a photo that comes along stands in for another
    for (const l of [...some.map((g) => g.left), ...idle.map((g) => g.left)]) for (const k of [...KINDS, 'others'] as const) {
      left[k] += l[k]
      for (const n of l.names[k]) if (left.names[k].length < NAMES) left.names[k].push(n)
    }
    for (const g of some) for (const v of g.videos) if (live.has(v)) left.live++; else leaveOut(left, 'videos', baseOf(v.path))
    const out: Incoming[] = [], made = new Map<Source, Incoming>(), given: Incoming[] = []
    for (const p of wanted) {
      made.set(p, { name: baseOf(p.path), size: p.size, type: typeOf(p.path), lastModified: p.lastModified, open: p.open, google: factsFor(p),
        ...(p.zip ? { from: { zip: p.zip.name, path: p.path, ...contentOf(p) } } : {}) })
    }
    const rootOf = (p: Source): Source => { let at = p; for (let next = insteadOf.get(at); next; next = insteadOf.get(at)) at = next.by; return at }
    for (const [p, photo] of made) {
      const first = insteadOf.get(p)
      if (first) {
        // Where the trip has the original, it is not left out: see `pairs`.
        if (first.as === 'twice' || !sameAs(p).some((o) => o.here !== undefined)) left[first.as]++;
        const by = made.get(rootOf(p))!;
        (by.or ??= []).push({ photo, as: first.as })
        if (first.as === 'edited' && by.from && !by.from.of && p.zip === rootOf(p).zip) by.from.of = placeOf(p)
      } else if (old.length && editsOf(p).some((e) => e.here !== undefined) && !sameAs(p).some((o) => o.here !== undefined)) { left.edited++; given.push(photo) }
      else out.push(photo)
    }
    const pairs: Taken['pairs'] = []
    for (const p of old) {
      if (p.here === undefined) continue
      const edits = editsOf(p), e = edits.find((x) => x.here !== undefined) ?? edits.find((x) => wanted.has(x))
      if (e && (e.here === undefined || e.here !== p.standIn)) pairs.push({ relPath: p.here, by: e.here ?? made.get(rootOf(e))! })
    }
    return { photos: out, left, zips: used, tells, pairs, given }
  }

  const loose = files.map((f) => nameFromZip(f.name)).find((n) => n !== null) ?? null
  const albums = folders.filter((f) => !f.year)
  const factsOnly = jsons.length > 0 && !telling.length
  const onlyFacts = !photos.length && factsOnly && problems.length === missing.length
  const none = [
    ...(!photos.length && !factsOnly && (sources.length || !problems.length) ? [NO_PHOTOS] : []), ...problems, ...notes,
    ...(!photos.length && factsOnly ? ['There are no photos in it, only the small files that say when and where photos were taken. Choose it together with the other parts.'] : []),
  ].join(' ')
  return {
    folders, problems, notes, none, onlyFacts, parts: missing.length > 0, zipped: files.some(isArchive), take,
    name: albums.length === 1 ? (albums[0].name && !/^(?:takeout|photos?|google (?:photos|fotos))$/i.test(albums[0].name) ? albums[0].name : loose) : null,
  }
}
