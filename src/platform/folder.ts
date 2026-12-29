// Access to the trip folder on the user's disk. Chrome/Edge: File System Access API (read-write).
// Other browsers: <input webkitdirectory> (read-only; the UI then downloads instead of saving).

import type { GoogleFacts } from '../core/google/sidecar'
import { isMediaPath } from '../core/media'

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
  /**
   * Keeps a photo, or a small file of Google's that goes with one, below a folder of someone's photos: `Ravi` or
   * `Ravi/DCIM`. Never in place of a file that is there: a photo gets a number then. Returns the path it was kept under.
   * Only for a folder that can be written.
   */
  addPhoto?(dir: string, name: string, file: File, opts?: AddPhotoOptions): Promise<string>
  /** Where another folder lies: it is this very one, it holds this one, or it is inside, as `Ravi/`. Null for neither, or when that cannot be told. */
  relation?(other: TripFolder): Promise<'same' | 'holds' | { inside: string } | null>
  /** All names directly in the trip folder, of files and folders alike: a new folder may have none of them. Only looks. */
  topNames?(): Promise<string[]>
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

/**
 * What writeFile may write is exactly this: travelbook.json (and its .tmp), exports/<file>, stickers/<file>,
 * versions/travelbook YYYY-MM-DD HHmmss.json. The one other thing the app puts into the trip folder is friends' photos,
 * when the person has them copied, by addPhoto and its own rules.
 */
export function assertAppWritePath(rel: string): void {
  const segs = rel.split('/')
  const ok = (segs.length === 1 && (segs[0] === 'travelbook.json' || segs[0] === 'travelbook.json.tmp'))
    || (segs.length === 2 && (segs[0] === 'exports' || segs[0] === 'stickers'))
    || (segs.length === 2 && segs[0] === 'versions' && VERSION_FILE.test(segs[1]))
  if (!ok || segs.some((s) => !s || s === '.' || s === '..' || s.includes('\\'))) {
    throw new Error(`The app may only write travelbook.json, exports/<file>, stickers/<file> and versions/travelbook <date> <time>.json, not "${rel}".`)
  }
}

export interface AddPhotoOptions {
  /** Under this very name or not at all (NameTaken), as Google's small files are found by the name. Always so for those themselves. */
  exact?: boolean
  /** Not under its plain name but with a number, though there is no such file. */
  numbered?: boolean
  signal?: AbortSignal
}
/** There is a file of that name already, and this one may have no other. */
export class NameTaken extends Error {
  constructor(path: string) { super(`There is another file called "${path}".`); this.name = 'NameTaken' }
}
/** The photo itself could not be read; nothing is wrong with where it was to go. */
export class PhotoUnreadable extends Error {
  constructor(cause: unknown) { super('The photo could not be read.', { cause }); this.name = 'PhotoUnreadable' }
}

/** Names that are one on some drives: upper and lower case, and the two ways to write an accent. */
export const foldName = (s: string): string => s.normalize('NFC').toLowerCase()
const OURS = new Set(['exports', 'stickers', 'versions', 'travelbook.json', 'travelbook.json.tmp'])
/** What some system takes for something else than a part of a name. */
const UNSAFE = /[<>:"|?*\\/\u0000-\u001f\u007f]|^\.|[. ]$/ // eslint-disable-line no-control-regex

/** Whether photos can be added below a folder of the trip, as `Ravi/`: a folder made by hand may have a name that not every system takes. */
export const canAddTo = (dir: string): boolean => { try { photoDirs(dir); return true } catch { return false } }

/** Photos go only below a folder in the trip folder, and never into the app's own ones. Returns the folders on the way. */
export function photoDirs(dir: string): string[] {
  const segs = dir.replace(/\/$/, '').split('/')
  if (segs.some((s) => !s || UNSAFE.test(s)) || OURS.has(foldName(segs[0]))) throw new Error(`The app may not add photos to "${dir}".`)
  return segs
}

const isDom = (e: unknown, ...names: string[]): boolean => e instanceof DOMException && names.includes(e.name)
const PIECE = 4 << 20

/** One at a time in this window; over all windows see copyIn. */
let turn: Promise<unknown> = Promise.resolve()
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const mine = turn.then(run)
  turn = mine.catch(() => {})
  return mine
}

/** Takes out what this app just made, as long as there is nothing in it. */
async function takeBack(dir: FileSystemDirectoryHandle, name: string, empty: () => Promise<boolean>): Promise<void> {
  for (let left = 5; ; left--) {
    try { if (await empty()) await dir.removeEntry(name); return } catch (e) {
      // It may take a moment until the browser lets go of a file.
      if (!left || !isDom(e, 'NoModificationAllowedError')) return
      await new Promise((r) => setTimeout(r, 40))
    }
  }
}

/**
 * The names in the folder photos were last added to. Listing one of thousands takes a while, so it is not done for each
 * photo. What came since then is still seen under its very name, which is asked for each time.
 */
interface Seen { path: string; at: number; names: Map<string, string[]> }
const SEEN_MS = 2000

/** The files beside it may be the only copies a person has: each step here keeps them safe (docs/superpowers/specs/2026-12-29-several-folders-design.md, "How"). */
async function addPhotoTo(root: FileSystemDirectoryHandle, dirs: readonly string[], name: string, file: File, { exact = false, numbered = false, signal }: AddPhotoOptions, last: { seen?: Seen }): Promise<string> {
  const only = exact || /\.json$/i.test(name), at: string[] = []
  const namesIn = async (d: FileSystemDirectoryHandle): Promise<string[]> => { const all: string[] = []; for await (const h of (d as DirHandle).values()) all.push(h.name); return all }
  let dir = root, there = 0
  for (; there < dirs.length; there++) {
    let seg = dirs[there]
    try { dir = await dir.getDirectoryHandle(seg) } catch (e) {
      if (!isDom(e, 'NotFoundError')) throw e
      const names = await namesIn(dir), like = names.includes(seg) ? seg /* made just now */ : names.find((n) => foldName(n) === foldName(seg))
      if (like === undefined) break
      // Another folder than the one the person was told of, unless only its accents are written another way; further down it is as good.
      if (!there && like.normalize('NFC') !== seg.normalize('NFC')) throw new Error(`There is a folder called "${like}" already.`)
      dir = await dir.getDirectoryHandle(seg = like)
    }
    at.push(seg)
  }
  const path = [...at, ...dirs.slice(there)].join('/')
  const note = (n: string) => { const k = foldName(n), l = taken.get(k); if (!l) taken.set(k, [n]); else if (!l.includes(n)) l.push(n) }
  let taken = new Map<string, string[]>()
  if (there === dirs.length && last.seen?.path === path && performance.now() - last.seen.at < SEEN_MS) taken = last.seen.names
  else {
    if (there === dirs.length) for (const n of await namesIn(dir)) note(n)
    last.seen = { path, at: performance.now(), names: taken }
  }

  // That it can be read, before anything is made.
  const piece = async (from: number) => {
    const data = await file.slice(from, from + PIECE).arrayBuffer().catch((e: unknown) => { throw new PhotoUnreadable(e) })
    // One that came short must not be closed, or half a photo would stay.
    if (data.byteLength !== Math.min(PIECE, file.size - from)) throw new PhotoUnreadable('It came short.')
    return data
  }
  if (!file.size) throw new Error('It is empty.')
  const first = await piece(0)
  signal?.throwIfAborted()

  const made: { dir: FileSystemDirectoryHandle; name: string }[] = []
  try {
    for (const seg of dirs.slice(there)) {
      const above = dir
      dir = await above.getDirectoryHandle(seg, { create: true })
      made.unshift({ dir: above, name: seg })
      at.push(seg)
    }
    const dot = name.lastIndexOf('.')
    for (let n = numbered ? 2 : 1; n < 100_000; n++) {
      const as = n === 1 ? name : `${name.slice(0, dot)} (${n})${name.slice(dot)}`
      if (await writeNew(as)) { note(as); return [...at, as].join('/') }
      if (only) throw new NameTaken([...at, name].join('/'))
    }
    throw new Error('There are too many files of that name.')
  } catch (e) {
    delete last.seen
    // Only empty ones can be removed so.
    for (const m of made) await takeBack(m.dir, m.name, async () => true)
    throw e
  }

  /** False when there is something of that name. */
  async function writeNew(as: string): Promise<boolean> {
    if (taken.get(foldName(as))?.some((n) => n !== as)) return false
    let handle: FileSystemFileHandle | null = null, mine = false
    const size = async () => (await handle!.getFile()).size
    try { handle = await dir.getFileHandle(as) } catch (e) {
      if (isDom(e, 'TypeMismatchError')) return false // a folder
      if (!isDom(e, 'NotFoundError')) throw e
    }
    // An empty one is what a computer that stopped has left: it is filled now. One that cannot be looked at is left alone.
    if (handle && await size().catch(() => 1)) return false
    if (!handle) { handle = await dir.getFileHandle(as, { create: true }); mine = true }
    let w: FileSystemWritableFileStream | null = null
    try {
      if (await size()) return false // someone was quicker
      try { w = await handle.createWritable({ keepExistingData: false, mode: 'exclusive' } as FileSystemCreateWritableOptions) } catch (e) {
        if (!isDom(e, 'NoModificationAllowedError')) throw e
        // Someone is writing to it, and while they are it cannot be removed.
        if (mine) await takeBack(dir, as, async () => await size() === 0)
        return false
      }
      for (let from = 0; from < file.size; from += PIECE) {
        const data = from ? await piece(from) : first
        signal?.throwIfAborted()
        await w.write(data)
      }
      signal?.throwIfAborted()
      // Closing puts what was written in place of what is there, so there must still be nothing.
      if (await size()) { await w.abort().catch(() => {}); return false }
      await w.close()
      // It is in its place now, so a drive that does not answer for a moment has not failed to take it.
      const kept = await size().catch(() => new Promise((r) => setTimeout(r, 200)).then(size)).catch(() => null)
      if (kept === null) throw new Error('It could not be checked after copying.')
      if (kept !== file.size) throw new Error('It was not kept whole.')
      return true
    } catch (e) {
      await w?.abort().catch(() => {})
      if (mine) await takeBack(dir, as, async () => await size() === 0)
      throw e
    }
  }
}

/** The handles of folders, to see how two lie to each other. */
const handles = new WeakMap<TripFolder, FileSystemDirectoryHandle>()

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
  const last = {}
  const folder: TripFolder = {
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
    async relation(other) {
      const theirs = handles.get(other)
      if (!theirs) return null
      if (await root.isSameEntry(theirs)) return 'same'
      const inside = await root.resolve(theirs)
      if (inside?.length) return { inside: `${inside.join('/')}/` }
      return (await theirs.resolve(root))?.length ? 'holds' : null
    },
    async topNames() {
      const names: string[] = []
      for await (const h of (root as DirHandle).values()) names.push(h.name)
      return names
    },
    ...(canWrite ? {
      async addPhoto(dir, name, file, opts = {}) {
        const dirs = photoDirs(dir)
        if (UNSAFE.test(name) || !(isMediaPath(name) || /.\.json$/i.test(name))) throw new Error(`The app may only add photos, not "${name}".`)
        return inTurn(() => addPhotoTo(root, dirs, name, file, opts, last))
      },
    } satisfies Pick<TripFolder, 'addPhoto'> : {}),
  }
  handles.set(folder, root)
  return folder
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

/** Someone else's folder, whose photos are to be copied: only read. `readOnly`: by the plain chooser, for a folder the other one refuses. */
export async function pickFriendFolder(readOnly = false): Promise<TripFolder> {
  const w = window as PickerWindow
  return w.showDirectoryPicker && !readOnly ? folderFromHandle(await w.showDirectoryPicker({ id: 'friend', mode: 'read' }), false) : pickFolderReadOnly()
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
