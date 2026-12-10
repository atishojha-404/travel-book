// Saving and loading travelbook.json for an open trip folder.
// Writable folder (File System Access): the file is written in place. createWritable() stages the data in a
// swap file and only replaces the real file when it is closed, so an interrupted save leaves the old
// travelbook.json intact; no separate .tmp + rename step is needed.
// Read-only folder (<input webkitdirectory>): the file is downloaded instead.
import { InvalidProject, parseProject, toJson, type Project } from '../core/serialize'
import type { Book } from '../core/model'
import type { TripFolder } from './folder'
import { getUserSticker, putUserSticker } from './store'

export const PROJECT_FILE = 'travelbook.json'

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

export function downloadFile(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export interface SaveDeps {
  getSticker?: (folderKey: string, id: string) => Promise<Blob | null>
  download?: (name: string, blob: Blob) => void | Promise<void>
}

async function toDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(bin)}`
}

function fromDataUrl(url: string): Blob | null {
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
  for await (const f of folder.list()) if (f.relPath === s.relPath) return f.file()
  return null
}

/**
 * Saves the book. Returns where it went. Writable folder: user stickers that only exist in IndexedDB are
 * copied to <trip>/stickers/ first (so the folder is self-contained), then travelbook.json is written.
 * Otherwise the project is downloaded with those stickers embedded as data URLs.
 */
export async function saveProject(book: Book, folder: TripFolder | null, folderKey: string, deps: SaveDeps = {}): Promise<'folder' | 'download'> {
  const get = deps.getSticker ?? getUserSticker
  const savedAt = new Date().toISOString()
  if (folder?.canWrite) {
    for (const s of book.userStickers) {
      const blob = await get(folderKey, s.id).catch(() => null)
      if (blob) await folder.writeFile(s.relPath, blob)
    }
    await folder.writeFile(PROJECT_FILE, toJson(book, { savedAt }))
    return 'folder'
  }
  const userStickerData: Record<string, string> = {}
  for (const s of book.userStickers) {
    const blob = await stickerBlob(folder, folderKey, s, get)
    if (blob) userStickerData[s.id] = await toDataUrl(blob)
  }
  await (deps.download ?? downloadFile)(PROJECT_FILE, new Blob([toJson(book, { savedAt, userStickerData })], { type: 'application/json' }))
  return 'download'
}
