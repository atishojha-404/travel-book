// Access to the trip folder on the user's disk. Chrome/Edge: File System Access API (read-write).
// Other browsers: <input webkitdirectory> (read-only; the UI then downloads instead of saving).

import type { GoogleFacts } from '../core/google/sidecar'

export interface TripFile {
  relPath: string // '/'-separated, relative to the trip folder
  size: number
  file(): Promise<File>
  /** What Google Photos says of it, where that was kept with it. */
  google?: GoogleFacts
  /** The photo that stands in for it, where that was kept with it. */
  standIn?: string
}

export interface TripFolder {
  name: string
  /** What the trip's draft is kept under, where that is not worked out from the photos (see folderKey). */
  key?: string
  /** The id of a trip whose photos are kept in the browser (see trips.ts). */
  device?: string
  canWrite: boolean
  list(): AsyncIterable<TripFile>
  readText(rel: string): Promise<string | null>
  /** One file by relative path, without listing the folder; null if it is not there. */
  getFile(rel: string): Promise<File | null>
  /** Throws if !canWrite. Creates intermediate folders. */
  writeFile(rel: string, data: Blob | string): Promise<void>
  /** Names of the saved copies directly in versions/, newest name first; [] when there is no versions/ folder. */
  listVersionFiles(): Promise<string[]>
  /** Removes one saved copy from versions/. Throws on a name that is not a saved copy, or on a read-only folder. */
  removeVersionFile(name: string): Promise<void>
}

/** A saved copy of travelbook.json in versions/: the name holds the local time it was made. */
export const VERSION_FILE = /^travelbook \d{4}-\d{2}-\d{2} \d{6}\.json$/
const pad = (n: number) => String(n).padStart(2, '0')
export function versionFileName(d: Date): string {
  return `travelbook ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.json`
}

export class ReadOnlyFolder extends Error {
  constructor() {
    super('This folder was opened read-only; the file is downloaded instead.')
    this.name = 'ReadOnlyFolder'
  }
}

type DirHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>
}

/** The app writes exactly these: travelbook.json (and its .tmp), exports/<file>, stickers/<file>, versions/travelbook YYYY-MM-DD HHmmss.json. Nothing else, ever. */
export function assertAppWritePath(rel: string): void {
  const segs = rel.split('/')
  const ok = (segs.length === 1 && (segs[0] === 'travelbook.json' || segs[0] === 'travelbook.json.tmp'))
    || (segs.length === 2 && (segs[0] === 'exports' || segs[0] === 'stickers'))
    || (segs.length === 2 && segs[0] === 'versions' && VERSION_FILE.test(segs[1]))
  if (!ok || segs.some((s) => !s || s === '.' || s === '..' || s.includes('\\'))) {
    throw new Error(`The app may only write travelbook.json, exports/<file>, stickers/<file> and versions/travelbook <date> <time>.json, not "${rel}".`)
  }
}

const parts = (rel: string) => rel.split('/').filter((p) => p && p !== '.')

// ---- File System Access implementation -----------------------------------------------------------

export function folderFromHandle(root: FileSystemDirectoryHandle, canWrite: boolean): TripFolder {
  async function* walk(dir: DirHandle, prefix: string): AsyncGenerator<TripFile> {
    for await (const h of dir.values()) {
      const rel = prefix + h.name
      if (h.kind === 'directory') yield* walk(h as DirHandle, rel + '/')
      else {
        const fh = h as FileSystemFileHandle
        // An unreadable entry must not abort the listing: it is listed with size 0 and its
        // file() rejects, so the caller can report it.
        let size = 0
        try { size = (await fh.getFile()).size } catch { /* surfaced by file() */ }
        yield { relPath: rel, size, file: () => fh.getFile() }
      }
    }
  }
  async function dirOf(segs: string[], create: boolean): Promise<FileSystemDirectoryHandle> {
    let d = root
    for (const s of segs) d = await d.getDirectoryHandle(s, { create })
    return d
  }
  return {
    name: root.name,
    canWrite,
    list: () => walk(root as DirHandle, ''),
    async readText(rel) {
      return (await this.getFile(rel))?.text() ?? null
    },
    async getFile(rel) {
      const segs = parts(rel)
      if (!segs.length) return null
      try {
        const dir = await dirOf(segs.slice(0, -1), false)
        return await (await dir.getFileHandle(segs[segs.length - 1])).getFile()
      } catch (e) {
        if (e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return null
        throw e
      }
    },
    async writeFile(rel, data) {
      if (!canWrite) throw new ReadOnlyFolder()
      assertAppWritePath(rel)
      const segs = parts(rel)
      const dir = await dirOf(segs.slice(0, -1), true)
      const w = await (await dir.getFileHandle(segs[segs.length - 1], { create: true })).createWritable()
      try { await w.write(data) } finally { await w.close() }
    },
    async listVersionFiles() {
      let dir: FileSystemDirectoryHandle
      try { dir = await root.getDirectoryHandle('versions') } catch (e) {
        if (e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return []
        throw e
      }
      const names: string[] = []
      for await (const h of (dir as DirHandle).values()) if (h.kind === 'file' && VERSION_FILE.test(h.name)) names.push(h.name)
      return names.sort().reverse()
    },
    async removeVersionFile(name) {
      if (!VERSION_FILE.test(name)) throw new Error(`Not a saved copy: "${name}".`)
      if (!canWrite) throw new ReadOnlyFolder()
      const dir = await root.getDirectoryHandle('versions')
      await dir.removeEntry(name)
    },
  }
}

// ---- <input webkitdirectory> implementation ------------------------------------------------------

/** Wraps the files of an `<input webkitdirectory>` selection. Paths drop the top folder name. */
export function folderFromFiles(files: ArrayLike<File>): TripFolder {
  const list = Array.from(files)
  let name = ''
  const byPath = new Map<string, File>()
  for (const f of list) {
    const segs = parts(f.webkitRelativePath || f.name)
    if (segs.length > 1) { name ||= segs[0]; segs.shift() }
    byPath.set(segs.join('/'), f)
  }
  return {
    name: name || 'Trip',
    canWrite: false,
    async *list() {
      for (const [relPath, f] of byPath) yield { relPath, size: f.size, file: async () => f }
    },
    async readText(rel) {
      const f = byPath.get(parts(rel).join('/'))
      return f ? f.text() : null
    },
    async getFile(rel) {
      return byPath.get(parts(rel).join('/')) ?? null
    },
    async writeFile() {
      throw new ReadOnlyFolder()
    },
    async listVersionFiles() {
      return [...byPath.keys()].filter((k) => k.startsWith('versions/') && VERSION_FILE.test(k.slice(9))).map((k) => k.slice(9)).sort().reverse()
    },
    async removeVersionFile(name) {
      if (!VERSION_FILE.test(name)) throw new Error(`Not a saved copy: "${name}".`)
      throw new ReadOnlyFolder()
    },
  }
}

/** The plain folder chooser (read-only; Save downloads). For a folder showDirectoryPicker refuses, such as one on an external drive. Rejects with an AbortError on cancel. */
export function pickFolderReadOnly(): Promise<TripFolder> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.webkitdirectory = true
    input.multiple = true
    input.style.display = 'none'
    input.dataset.testid = 'folder-input'
    const done = () => input.remove()
    input.addEventListener('change', () => {
      done()
      if (input.files?.length) resolve(folderFromFiles(input.files))
      else reject(new DOMException('No folder chosen', 'AbortError'))
    })
    input.addEventListener('cancel', () => { done(); reject(new DOMException('No folder chosen', 'AbortError')) })
    document.body.append(input)
    input.click()
  })
}

/** Whether this browser can open a folder at all; phones have come to it late. */
export const canPickFolder = (): boolean => hasFolderWriteAccess() || 'webkitdirectory' in document.createElement('input')

/** What to choose from: pictures, which brings a phone's gallery. */
export const PHOTO_ACCEPT = 'image/*'
/** Reported to open Android's file chooser, which hands over photos with their places, rather than the gallery, which takes them out. */
export const PHOTO_FILES_ACCEPT = 'image/*,application/octet-stream'

/** Where choosing pictures brings only the gallery, so that files kept elsewhere need a chooser of their own; other systems offer both in one. */
export const galleryOnly = (): boolean => /Android/.test(navigator.userAgent)

/** The device's own chooser for photos, many at once. Must be called from a press. Rejects with an AbortError on cancel. */
export const pickPhotos = (accept = PHOTO_ACCEPT): Promise<File[]> => pickFiles(accept, 'photos-input', 'No photos chosen')
/** The same for zips. */
export const pickZips = (): Promise<File[]> => pickFiles('.zip,application/zip,application/x-zip-compressed', 'zip-input', 'No zip chosen')

function pickFiles(accept: string, testid: string, none: string): Promise<File[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = true
    input.style.display = 'none'
    input.dataset.testid = testid
    const cancelled = () => { input.remove(); reject(new DOMException(none, 'AbortError')) }
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? [])
      if (!files.length) { cancelled(); return }
      input.remove()
      resolve(files)
    })
    input.addEventListener('cancel', cancelled)
    document.body.append(input)
    input.click()
  })
}

type PickerWindow = Window & {
  showDirectoryPicker?: (opts: { id?: string; mode: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>
}

export const hasFolderWriteAccess = (): boolean => typeof (window as PickerWindow).showDirectoryPicker === 'function'

/** Must be called from a user gesture. Rejects with an AbortError if the user cancels. */
export async function pickFolder(): Promise<TripFolder> {
  const w = window as PickerWindow
  if (w.showDirectoryPicker) {
    const handle = await w.showDirectoryPicker({ id: 'trip', mode: 'readwrite' })
    return folderFromHandle(handle, true)
  }
  return pickFolderReadOnly()
}

/**
 * folderKey = name + photo count + photo bytes: the autosave's id. It changes when photos are added or
 * removed; the autosave of a same-name folder is then still found (store.ts findAutosave).
 */
export function folderKey(name: string, files: { size: number }[]): string {
  return `${name}|${files.length}|${files.reduce((s, f) => s + f.size, 0)}`
}

/** The key of a trip kept in the browser: its name, for what is found by a folder's name, and its id. It stays the same when photos are added. */
export const deviceKeyOf = (name: string, id: string): string => `${name}|device|${id}`
export const isDeviceKey = (key: string): boolean => /\|device\|[^|]+$/.test(key)
