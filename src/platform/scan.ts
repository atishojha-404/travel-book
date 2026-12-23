// Scans a trip folder: lists every file, keeps the photos and reads their EXIF.
// A file that cannot be read is skipped and reported, never aborting the scan.
import { isMediaPath, isVideoPath, kindFromPath, readExif, type ExifInfo, type MediaItem } from '../core/media'
import { folderKey, type TripFile, type TripFolder } from './folder'

export interface ScanFailure { id: string; kind: MediaItem['kind']; error: string }

export interface ScanResult {
  key: string // folderKey over the photos (not OS clutter, sidecars or videos)
  items: MediaItem[] // sorted by relPath
  files: Map<string, TripFile> // relPath -> file, for the photos in items
  failures: ScanFailure[]
  videos: string[] // relPaths; shown dimmed on the pick screen, never used in the book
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
      items.push({ id: e.relPath, relPath: e.relPath, size: e.size, kind, takenAt: null, camera: null, orientation: 1, width: 0, height: 0, ...info })
      onProgress?.('reading', ++processed, media.length)
    }
  }))
  items.sort((a, b) => a.relPath.localeCompare(b.relPath))
  failures.sort((a, b) => a.id.localeCompare(b.id))
  const ok = new Set(items.map((it) => it.id))
  const files = new Map(media.filter((e) => ok.has(e.relPath)).map((e) => [e.relPath, e]))
  const videos = all.filter((e) => isVideoPath(e.relPath)).map((e) => e.relPath).sort()
  return { key: folder.key ?? folderKey(folder.name, media), items, files, failures, videos }
}
