// Scans a trip folder: lists every file, keeps the photos and reads their EXIF.
// A file that cannot be read is skipped and reported, never aborting the scan.
import { agrees, factsOf, factsOfAll, strength, type Claim } from '../core/google/evidence'
import { MAX_JSON, baseOf, folderOf, nameParts, readSidecar, type GoogleFacts } from '../core/google/sidecar'
import { isMediaPath, isVideoPath, kindFromPath, readExif, type ExifInfo, type MediaItem } from '../core/media'
import { jsonText, sortFolder, type FolderFile } from './googleFolder'
import { foldName, folderKey, type TripFile, type TripFolder } from './folder'

export interface ScanFailure { id: string; kind: MediaItem['kind']; error: string }

export interface ScanResult {
  key: string // folderKey over the photos (not OS clutter, sidecars or videos)
  items: MediaItem[] // sorted by relPath
  files: Map<string, TripFile> // relPath -> file, for the photos in items
  failures: ScanFailure[]
  /**
   * Photos below a folder with nothing in them, which are in no other list here: what a copying that was cut off leaves.
   * To be told of only when the book has them.
   */
  empty: ScanFailure[]
  videos: string[] // relPaths; shown dimmed on the pick screen, never used in the book
  zips: number // that lie in it as they are
  /** Google's small files that say something of a photo, so that they can stay with it. */
  smallFiles(id: string): Promise<TripFile[]>
}

const EXIF_CONCURRENCY = 8
const APP_OUTPUT = /^(travelbook\.json(\.tmp)?|exports\/.*|stickers\/.*|versions\/.*)$/
/** Hidden files and folders (.DS_Store, .thumbnails/, .Trash/...) are never trip photos. */
const HIDDEN = /(^|\/)\./

/** Whether a file in the trip folder is one of its photos, going by its path. */
export const isTripPhoto = (relPath: string): boolean => isMediaPath(relPath) && !APP_OUTPUT.test(relPath) && !HIDDEN.test(relPath)

export const errorText = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message}` : String(e))

/** `comparing`: photos of one name and size, in a folder from Google Photos; most folders have none. */
export type ScanPhase = 'listing' | 'reading' | 'comparing'
export type ScanProgress = (phase: ScanPhase, done: number, total: number | null) => void

/** `ofTheApp`: false for a folder that is no trip, where one called exports is the person's own. */
export async function scanFolder(folder: TripFolder, exif: (b: Blob) => Promise<ExifInfo> = readExif, onProgress?: ScanProgress, ofTheApp = true): Promise<ScanResult> {
  // The app's own output (project file, exports, uploaded stickers) is neither a trip photo nor part of the folder
  // key: otherwise saving would re-scan stickers/exports as photos and orphan this trip's autosave. The key covers
  // the photos only, so Finder's .DS_Store, Thumbs.db, sidecars or a new video never change it.
  const all: TripFile[] = []
  let listed = 0
  for await (const e of folder.list()) {
    if ((ofTheApp && APP_OUTPUT.test(e.relPath)) || HIDDEN.test(e.relPath)) continue
    all.push(e)
    if (isMediaPath(e.relPath)) onProgress?.('listing', ++listed, null)
  }
  const media = all.filter((e) => isMediaPath(e.relPath))
  // What Google Photos put beside its photos, if they are from there: read only for what a photo itself does not say.
  onProgress?.('reading', 0, media.length) // switch phase at once, before the first file finishes
  const asFound = (e: TripFile): FolderFile => ({ path: e.relPath, size: e.size, file: e })
  const found = new Map(media.map((e) => [e, asFound(e)])), clips = all.filter((e) => isVideoPath(e.relPath)).map(asFound)
  const jsons = all.filter((e) => /\.json$/i.test(e.relPath) && e.size <= MAX_JSON).map(asFound)
  const google = await sortFolder([...found.values()], jsons, clips, (done, total) => onProgress?.('comparing', done, total))
  const factsFor = async (e: TripFile): Promise<GoogleFacts | null> =>
    e.google ?? await factsOf(google.claims.get(found.get(e)!) ?? [], jsonText) ?? await factsOfAll(google.either.get(found.get(e)!) ?? [], jsonText)
  let processed = 0
  onProgress?.('reading', 0, media.length)

  const items: MediaItem[] = []
  const failures: ScanFailure[] = [], empty: ScanFailure[] = []
  let i = 0
  await Promise.all(Array.from({ length: Math.min(EXIF_CONCURRENCY, media.length) }, async () => {
    while (i < media.length) {
      const e = media[i++]
      const kind = kindFromPath(e.relPath)
      let file: File
      try { file = await e.file() } catch (err) {
        failures.push({ id: e.relPath, kind, error: errorText(err) })
        onProgress?.('reading', ++processed, media.length) // a failure still counts as processed
        continue
      }
      if (!file.size && e.relPath.includes('/')) {
        empty.push({ id: e.relPath, kind, error: 'It is empty.' })
        onProgress?.('reading', ++processed, media.length)
        continue
      }
      const info = await exif(file).catch(() => null) // missing EXIF is normal; keep the photo
      const item: MediaItem = { id: e.relPath, relPath: e.relPath, size: e.size, kind, takenAt: null, camera: null, orientation: 1, width: 0, height: 0, ...info }
      const nowhere = !item.gps || (item.gps[0] === 0 && item.gps[1] === 0) // some cameras write zeros
      if (!item.takenAt || nowhere) {
        const { utc, uploaded, gps, alt } = await factsFor(e) ?? {}
        if (!item.takenAt && utc !== undefined) item.google = { utc, ...(uploaded ? { uploaded } : {}) }
        if (nowhere && gps) { item.gps = gps; if (alt !== undefined) item.alt = alt; else delete item.alt }
      }
      items.push(item)
      onProgress?.('reading', ++processed, media.length)
    }
  }))
  items.sort((a, b) => a.relPath.localeCompare(b.relPath))
  for (const l of [failures, empty]) l.sort((a, b) => a.id.localeCompare(b.id))
  const ok = new Set(items.map((it) => it.id)), bad = new Set([...failures, ...empty].map((f) => f.id)), standIns = google.standIns()
  const files = new Map(media.filter((e) => ok.has(e.relPath)).map((e) => [e.relPath, e]))
  for (const it of items) {
    // A photo that cannot be read stands in for none.
    const e = files.get(it.id)!
    let by = standIns.get(found.get(e)!)?.by
    while (by && !ok.has(by.path)) by = standIns.get(by)?.by
    if (by) it.standIn = by.path
    else if (e.standIn !== undefined && !bad.has(e.standIn)) it.standIn = e.standIn
  }
  const videos = clips.filter((v) => !google.live.has(v)).map((v) => v.path).sort()
  /** Those named after a photo of this name, whatever its ending: that there is one, even of a photo that is not here, can be all that tells whose an edited copy is. */
  let byName: Map<string, FolderFile[]> | null = null
  const alike = (relPath: string): FolderFile[] => {
    if (!byName) {
      byName = new Map()
      for (const j of jsons) { const of = PHOTO_JSON.exec(baseOf(j.path)); if (of) { const k = nameKey(j.path, of[1]); byName.set(k, [...byName.get(k) ?? [], j]) } }
    }
    return namesOf(relPath).flatMap((name) => byName!.get(nameKey(relPath, name)) ?? [])
  }
  const smallFiles = async (id: string): Promise<TripFile[]> => {
    const e = files.get(id), f = e && found.get(e)
    if (!e || !f) return []
    // Of two names that differ only in upper and lower case, which cannot lie side by side everywhere, the photo's own.
    const out = new Map<string, FolderFile>(), take = (j: FolderFile) => { const k = foldName(j.path); if (!out.has(k)) out.set(k, j) }
    const claims = [...google.claims.get(f) ?? [], ...(google.either.get(f) ?? []).flat()].sort((a, b) => Number(!!a.strict) - Number(!!b.strict))
    for (const c of claims) if (await says(c)) for (const j of [c.json, ...c.row ?? []]) take(j)
    for (const j of alike(e.relPath)) if (await titleOf(j) !== undefined) take(j)
    return [...out.values()].map((j) => j.file)
  }
  return { key: folder.key ?? folderKey(folder.name, media), items, files, failures, empty, videos, smallFiles, zips: all.filter((e) => /\.zip$/i.test(e.relPath)).length }
}

const PHOTO_JSON = /^(.+?)\.(?:jpe?g|png|hei[cf]|dng)(?:\.[a-z-]*)?(?:\(\d+\))?\.json$/i
const nameKey = (path: string, name: string) => `${folderOf(path)}\n${name.normalize('NFC').toLowerCase()}`
/** What a small file that says something of a photo may be named after: the photo, without or with its number, or the one it is an edited copy of. */
function namesOf(relPath: string): string[] {
  const { stem, n } = nameParts(relPath), dash = stem.lastIndexOf('-')
  return [...new Set([stem, stem + n, ...(dash > 0 ? [stem.slice(0, dash)] : [])])]
}
/** Google cuts long names, but not to fewer letters than this. */
const CUT = 40
/** Tells of a photo's path whether one of these small files may be taken for its own, going by names alone. */
export function spokenFor(jsons: readonly string[]): (relPath: string) => boolean {
  const names = new Set<string>(), cut = new Map<string, string[]>()
  for (const j of jsons) {
    const of = PHOTO_JSON.exec(baseOf(j)), body = baseOf(j).replace(/(?:\(\d+\))?\.json$/i, '')
    if (of) names.add(nameKey(j, of[1]))
    names.add(nameKey(j, body))
    if (body.length >= CUT) cut.set(folderOf(j), [...cut.get(folderOf(j)) ?? [], nameKey(j, body)])
  }
  return (p) => namesOf(p).some((name) => names.has(nameKey(p, name))) || !!cut.get(folderOf(p))?.some((k) => nameKey(p, baseOf(p)).startsWith(k))
}
/** Undefined for a file that is not Google's. */
const titleOf = async (j: FolderFile): Promise<string | null | undefined> => readSidecar(await jsonText(j).catch(() => ''))?.title
/** Whether a small file has a part in what is known of a photo, if only that nobody can tell. */
async function says(c: Claim<FolderFile>): Promise<boolean> {
  const title = await titleOf(c.json)
  return title !== undefined && (c.doubt ? title !== null && agrees(title, c.of, c.given, true) > 0 : strength(c, title) > 0)
}
