// Scans a trip folder: lists every file, keeps the photos and reads their EXIF.
// A file that cannot be read is skipped and reported, never aborting the scan.
import { MAX_JSON, factsOf, sortGoogle, type GoogleFacts } from '../core/google/sidecar'
import { isMediaPath, isVideoPath, kindFromPath, readExif, type ExifInfo, type MediaItem } from '../core/media'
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

export type ScanPhase = 'listing' | 'reading'
export type ScanProgress = (phase: ScanPhase, done: number, total: number | null) => void

export async function scanFolder(folder: TripFolder, exif: (b: Blob) => Promise<ExifInfo> = readExif, onProgress?: ScanProgress): Promise<ScanResult> {
  // The app's own output (project file, exports, uploaded stickers) is neither a trip photo nor part of the folder
  // key: otherwise saving would re-scan stickers/exports as photos and orphan this trip's autosave. The key covers
  // the photos only, so Finder's .DS_Store, Thumbs.db, sidecars or a new video never change it.
  const all: TripFile[] = []
  let found = 0
  for await (const e of folder.list()) {
    if (APP_OUTPUT.test(e.relPath) || HIDDEN.test(e.relPath)) continue
    all.push(e)
    if (isMediaPath(e.relPath)) onProgress?.('listing', ++found, null)
  }
  const media = all.filter((e) => isMediaPath(e.relPath))
  // What Google Photos put beside its photos, if they are from there: read only for what a photo itself does not say.
  const jsons = new Map(all.filter((e) => /\.json$/i.test(e.relPath) && e.size <= MAX_JSON).map((e) => [e.relPath, e]))
  const clips = all.filter((e) => isVideoPath(e.relPath)).map((e) => e.relPath)
  const google = sortGoogle(media.map((e) => ({ path: e.relPath, size: e.size })), [...jsons.keys()], clips)
  const factsFor = (e: TripFile): Promise<GoogleFacts | null> | GoogleFacts | null =>
    e.google ?? factsOf(google.jsonOf.get(e.relPath) ?? [], async (p) => (await jsons.get(p)!.file()).text())
  onProgress?.('reading', 0, media.length) // switch phase at once, before the first file finishes
  let processed = 0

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
      if (!item.takenAt || !item.gps) {
        const { utc, uploaded, gps, alt } = await factsFor(e) ?? {}
        if (!item.takenAt && utc !== undefined) item.google = { utc, ...(uploaded ? { uploaded } : {}) }
        if (!item.gps && gps) { item.gps = gps; if (alt !== undefined) item.alt = alt }
      }
      const standIn = google.insteadOf.get(e.relPath)
      if (standIn !== undefined) item.standIn = standIn
      items.push(item)
      onProgress?.('reading', ++processed, media.length)
    }
  }))
  items.sort((a, b) => a.relPath.localeCompare(b.relPath))
  failures.sort((a, b) => a.id.localeCompare(b.id))
  const ok = new Set(items.map((it) => it.id))
  const files = new Map(media.filter((e) => ok.has(e.relPath)).map((e) => [e.relPath, e]))
  // A photo that cannot be read stands in for none.
  for (const it of items) if (it.standIn !== undefined && !ok.has(it.standIn)) delete it.standIn
  const videos = clips.filter((v) => !google.live.has(v)).sort()
  return { key: folder.key ?? folderKey(folder.name, media), items, files, failures, videos, zips: all.filter((e) => /\.zip$/i.test(e.relPath)).length }
}
