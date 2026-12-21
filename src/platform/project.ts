// Saving and loading travelbook.json for an open trip folder.
// Writable folder (File System Access): the file is written in place. createWritable() stages the data in a
// swap file and only replaces the real file when it is closed, so an interrupted save leaves the old
// travelbook.json intact; no separate .tmp + rename step is needed.
// Read-only folder (<input webkitdirectory>): the file is downloaded instead.
import { InvalidProject, parseProject, SAFE_ID, STICKER_DATA_URL, toJson, type Project } from '../core/serialize'
import type { Book } from '../core/model'
import { downloadBlob } from './download'
import { VERSION_FILE, versionFileName, type TripFolder } from './folder'
import { getUserSticker, putUserSticker } from './store'

export const PROJECT_FILE = 'travelbook.json'
/** How many earlier travelbook.json copies stay in the trip folder's versions/ folder. */
export const FOLDER_VERSIONS_KEPT = 10

/** Thrown by a persist function when the user declines a question asked before saving; not an error to show. */
export class SaveCancelled extends Error {
  constructor() { super('Save cancelled'); this.name = 'SaveCancelled' }
}

export type FolderProject = { kind: 'none' } | { kind: 'ok'; project: Project } | { kind: 'bad'; message: string }

/** Parses project text; a damaged or too-new file becomes `bad` with a readable message. */
export function readProjectText(text: string): FolderProject {
  try { return { kind: 'ok', project: parseProject(text) } } catch (e) {
    if (e instanceof InvalidProject) return { kind: 'bad', message: e.message }
    throw e
  }
}

export async function readFolderProject(folder: TripFolder): Promise<FolderProject> {
  const text = await folder.readText(PROJECT_FILE)
  return text === null ? { kind: 'none' } : readProjectText(text)
}

export interface SaveDeps {
  getSticker?: (folderKey: string, id: string) => Promise<Blob | null>
  download?: (name: string, blob: Blob) => void | Promise<void>
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47]

/** PNG or SVG: the blob's own type, else its bytes, else the sticker's file extension. */
function stickerType(blob: Blob, bytes: Uint8Array, relPath: string): string {
  if (blob.type === 'image/png' || blob.type === 'image/svg+xml') return blob.type
  if (PNG_MAGIC.every((b, i) => bytes[i] === b)) return 'image/png'
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart().toLowerCase()
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml'
  return relPath.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : 'image/png'
}

/** A data URL the project reader accepts (it only takes PNG and SVG stickers). */
async function toDataUrl(blob: Blob, relPath: string): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${stickerType(blob, bytes, relPath)};base64,${btoa(bin)}`
}

function fromDataUrl(url: string): Blob | null {
  if (!STICKER_DATA_URL.test(url)) return null
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(url)
  if (!m) return null
  try {
    const bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3])
    return new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: m[1] })
  } catch { return null }
}

/** Puts stickers embedded in a downloaded project back where the editor looks for them. */
export async function restoreStickers(
  folderKey: string, data: Record<string, string>,
  put: (folderKey: string, id: string, blob: Blob) => Promise<void> = putUserSticker,
): Promise<void> {
  for (const [id, url] of Object.entries(data)) {
    const blob = fromDataUrl(url)
    if (blob) await put(folderKey, id, blob)
  }
}

/** A sticker's image: the IndexedDB copy, else (read-only folders) the file in the trip's stickers/ folder. */
async function stickerBlob(folder: TripFolder | null, folderKey: string, s: { id: string; relPath: string }, get: NonNullable<SaveDeps['getSticker']>): Promise<Blob | null> {
  const stored = await get(folderKey, s.id).catch(() => null)
  if (stored || !folder) return stored
  return folder.getFile(s.relPath).catch(() => null)
}

const EXT: Record<string, string> = { 'image/png': 'png', 'image/svg+xml': 'svg' }

/**
 * Copies user stickers that only exist in IndexedDB into <trip>/stickers/. The file name comes from the sticker
 * id and the image's own type, never from the project file, and an existing file is never replaced: the same
 * size counts as already copied, anything else gets a -2, -3... suffix. Returns the book with the paths used.
 */
async function copyStickers(book: Book, folder: TripFolder, folderKey: string, get: NonNullable<SaveDeps['getSticker']>): Promise<Book> {
  if (!book.userStickers.length) return book
  const sizes = new Map<string, number>()
  for await (const f of folder.list()) if (f.relPath.startsWith('stickers/')) sizes.set(f.relPath, f.size)
  const out = []
  for (const s of book.userStickers) {
    const blob = SAFE_ID.test(s.id) ? await get(folderKey, s.id).catch(() => null) : null
    const ext = blob && EXT[blob.type]
    if (!blob || !ext) { out.push(s); continue }
    let relPath = ''
    for (let n = 1; !relPath; n++) {
      const name = `stickers/${s.id}${n > 1 ? `-${n}` : ''}.${ext}`
      const have = sizes.get(name)
      if (have === undefined) { await folder.writeFile(name, blob); sizes.set(name, blob.size); relPath = name }
      else if (have === blob.size) relPath = name
    }
    out.push({ id: s.id, relPath })
  }
  return { ...book, userStickers: out }
}

export interface SaveOutcome {
  target: 'folder' | 'download'
  /** The sticker paths as written (a name already taken by another file gets a -2 suffix). */
  userStickers: Book['userStickers']
  /** Why the previous travelbook.json could not be kept in versions/ (the save itself still went through). */
  versionWarning?: string
}

/**
 * Keeps the travelbook.json being replaced as versions/travelbook <its save time>.json, unless it holds the same
 * book (only savedAt differs), then trims versions/ to the newest FOLDER_VERSIONS_KEPT. Returns a warning, never throws.
 */
async function keepPreviousCopy(folder: TripFolder, book: Book): Promise<string | undefined> {
  try {
    const old = await folder.readText(PROJECT_FILE)
    if (old === null) return undefined
    const parsed = readProjectText(old)
    if (parsed.kind === 'ok' && JSON.stringify(parsed.project.book) === JSON.stringify(book)) return undefined
    const at = parsed.kind === 'ok' && parsed.project.savedAt ? new Date(parsed.project.savedAt) : null
    const name = versionFileName(at && !Number.isNaN(at.getTime()) ? at : new Date())
    await folder.writeFile(`versions/${name}`, old)
    const names = (await folder.listVersionFiles()).filter((n) => VERSION_FILE.test(n)).sort().reverse()
    for (const n of names.slice(FOLDER_VERSIONS_KEPT)) await folder.removeVersionFile(n)
    return undefined
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

/**
 * Saves the book. Returns where it went and the sticker paths used. Writable folder: user stickers that only exist in IndexedDB are
 * copied to <trip>/stickers/ first (so the folder is self-contained), then travelbook.json is written.
 * Otherwise the project is downloaded with those stickers embedded as data URLs.
 */
export async function saveProject(book: Book, folder: TripFolder | null, folderKey: string, deps: SaveDeps = {}): Promise<SaveOutcome> {
  const get = deps.getSticker ?? getUserSticker
  const savedAt = new Date().toISOString()
  if (folder?.canWrite) {
    const versionWarning = await keepPreviousCopy(folder, book)
    const stickers = await copyStickers(book, folder, folderKey, get)
    await folder.writeFile(PROJECT_FILE, toJson(stickers, { savedAt }))
    return { target: 'folder', userStickers: stickers.userStickers, ...(versionWarning ? { versionWarning } : {}) }
  }
  const userStickerData: Record<string, string> = {}
  for (const s of book.userStickers) {
    const blob = await stickerBlob(folder, folderKey, s, get)
    if (blob) userStickerData[s.id] = await toDataUrl(blob, s.relPath)
  }
  await (deps.download ?? downloadBlob)(PROJECT_FILE, new Blob([toJson(book, { savedAt, userStickerData })], { type: 'application/json' }))
  return { target: 'download', userStickers: book.userStickers }
}
