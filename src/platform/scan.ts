// Scans a trip folder: lists every file, keeps the photos and reads their EXIF.
// A file that cannot be read is skipped and reported, never aborting the scan.
import { factsOf, factsOfAll } from '../core/google/evidence'
import { MAX_JSON, type GoogleFacts } from '../core/google/sidecar'
import { isMediaPath, isVideoPath, kindFromPath, readExif, type ExifInfo, type MediaItem } from '../core/media'
import { jsonText, sortFolder, type FolderFile } from './googleFolder'
import { folderKey, type TripFile, type TripFolder } from './folder'

export interface ScanFailure { id: string; kind: MediaItem['kind']; error: string }

export interface ScanResult {
  key: string // folderKey over the photos (not OS clutter, sidecars or videos)
  items: MediaItem[] // sorted by relPath
  files: Map<string, TripFile> // relPath -> file, for the photos in items
  failures: ScanFailure[]
  videos: string[] // relPaths; shown dimmed on the pick screen, never used in the book
  zips: number // that lie in it as they are
}

const EXIF_CONCURRENCY = 8
const APP_OUTPUT = /^(travelbook\.json(\.tmp)?|exports\/.*|stickers\/.*|versions\/.*)$/
/** Hidden files and folders (.DS_Store, .thumbnails/, .Trash/...) are never trip photos. */
const HIDDEN = /(^|\/)\./

export const errorText = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message}` : String(e))

/** `comparing`: photos of one name and size, in a folder from Google Photos; most folders have none. */
export type ScanPhase = 'listing' | 'reading' | 'comparing'
export type ScanProgress = (phase: ScanPhase, done: number, total: number | null) => void

export async function scanFolder(folder: TripFolder, exif: (b: Blob) => Promise<ExifInfo> = readExif, onProgress?: ScanProgress): Promise<ScanResult> {
  // The app's own output (project file, exports, uploaded stickers) is neither a trip photo nor part of the folder
  // key: otherwise saving would re-scan stickers/exports as photos and orphan this trip's autosave. The key covers
  // the photos only, so Finder's .DS_Store, Thumbs.db, sidecars or a new video never change it.
  const all: TripFile[] = []
  let listed = 0
  for await (const e of folder.list()) {
    if (APP_OUTPUT.test(e.relPath) || HIDDEN.test(e.relPath)) continue
    all.push(e)
    if (isMediaPath(e.relPath)) onProgress?.('listing', ++listed, null)
  }
  const media = all.filter((e) => isMediaPath(e.relPath))
  // What Google Photos put beside its photos, if they are from there: read only for what a photo itself does not say.
  onProgress?.('reading', 0, media.length) // switch phase at once, before the first file finishes
  const asFound = (e: TripFile): FolderFile => ({ path: e.relPath, size: e.size, file: e })
  const found = new Map(media.map((e) => [e, asFound(e)])), clips = all.filter((e) => isVideoPath(e.relPath)).map(asFound)
  const google = await sortFolder([...found.values()], all.filter((e) => /\.json$/i.test(e.relPath) && e.size <= MAX_JSON).map(asFound), clips, (done, total) => onProgress?.('comparing', done, total))
  const factsFor = async (e: TripFile): Promise<GoogleFacts | null> =>
    e.google ?? await factsOf(google.claims.get(found.get(e)!) ?? [], jsonText) ?? await factsOfAll(google.either.get(found.get(e)!) ?? [], jsonText)
  let processed = 0
  onProgress?.('reading', 0, media.length)

  const items: MediaItem[] = []
  const failures: ScanFailure[] = []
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
  failures.sort((a, b) => a.id.localeCompare(b.id))
  const ok = new Set(items.map((it) => it.id)), bad = new Set(failures.map((f) => f.id)), standIns = google.standIns()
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
  return { key: folder.key ?? folderKey(folder.name, media), items, files, failures, videos, zips: all.filter((e) => /\.zip$/i.test(e.relPath)).length }
}
