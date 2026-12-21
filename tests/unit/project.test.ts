import { describe, expect, it } from 'vitest'
import { newBook, type Book } from '../../src/core/model'
import { parseProject, sameBook } from '../../src/core/serialize'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { applyStyle } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { folderFromHandle, VERSION_FILE, versionFileName, type TripFolder } from '../../src/platform/folder'
import { PROJECT_FILE, readFolderProject, restoreStickers, saveProject } from '../../src/platform/project'

function fakeFolder(canWrite: boolean, files: Record<string, string | Blob> = {}): TripFolder & { written: Map<string, Blob | string>; removed: string[]; listed: { n: number } } {
  const written = new Map<string, Blob | string>()
  const removed: string[] = []
  const listed = { n: 0 }
  return {
    name: 'Trip', canWrite, written, removed, listed,
    async listVersionFiles() { listed.n++; return Object.keys(files).filter((k) => k.startsWith('versions/')).map((k) => k.slice(9)).filter((n) => VERSION_FILE.test(n)).sort().reverse() },
    async removeVersionFile(name) { if (!canWrite) throw new Error('ro'); removed.push(name) },
    async *list() { for (const [relPath, d] of Object.entries(files)) yield { relPath, size: typeof d === 'string' ? d.length : (d as Blob).size, file: async () => (typeof d === 'string' ? new File([d], relPath) : (d as File)) } },
    async readText(rel) { const d = files[rel]; return typeof d === 'string' ? d : null },
    async getFile(rel) { const d = files[rel]; return d === undefined ? null : typeof d === 'string' ? new File([d], rel) : (d as File) },
    async writeFile(rel, data) { if (!canWrite) throw new Error('ro'); written.set(rel, data) },
  }
}
const book = (): Book => ({ ...newBook('Goa', 'A'), userStickers: [{ id: 'u1', relPath: 'stickers/u1.png' }, { id: 'u2', relPath: 'stickers/u2.svg' }] })
const png = new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'image/png' })

describe('saveProject', () => {
  it('writes travelbook.json into a writable folder and copies IndexedDB-only stickers next to it', async () => {
    const f = fakeFolder(true)
    const where = await saveProject(book(), f, 'k', { getSticker: async (_k, id) => (id === 'u1' ? png : null), download: () => { throw new Error('no download') } })
    expect(where.target).toBe('folder')
    expect([...f.written.keys()].sort()).toEqual(['stickers/u1.png', PROJECT_FILE].sort())
    const text = f.written.get(PROJECT_FILE) as string
    const p = parseProject(text)
    expect(p.book).toEqual(book())
    expect(Date.parse(p.savedAt!)).not.toBeNaN()
    expect(p.userStickerData).toEqual({})
  })

  it('writes the sticker files before the project file', async () => {
    const order: string[] = []
    const f = { ...fakeFolder(true), writeFile: async (rel: string) => { order.push(rel) } }
    await saveProject(book(), f, 'k', { getSticker: async () => png, download: () => {} })
    expect(order[order.length - 1]).toBe(PROJECT_FILE)
  })

  it('downloads travelbook.json from a read-only folder, embedding stickers as data URLs', async () => {
    const f = fakeFolder(false)
    let got: { name: string; text: string } | null = null
    const where = await saveProject(book(), f, 'k', {
      getSticker: async (_k, id) => (id === 'u1' ? png : null),
      download: (name, blob) => blob.text().then((text) => { got = { name, text } }),
    })
    expect(where.target).toBe('download')
    await new Promise((r) => setTimeout(r, 0))
    expect(got!.name).toBe(PROJECT_FILE)
    const p = parseProject(got!.text)
    expect(p.userStickerData).toEqual({ u1: 'data:image/png;base64,AQID+g==' })
  })

  it('a sticker blob without a type is embedded as PNG or SVG (from its bytes or path), so the file opens again', async () => {
    const pngBytes = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])])
    const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'])
    let text = ''
    await saveProject(book(), fakeFolder(false), 'k', {
      getSticker: async (_k, id) => (id === 'u1' ? pngBytes : svg),
      download: async (_n, blob) => { text = await blob.text() },
    })
    const p = parseProject(text)
    expect(p.userStickerData.u1).toMatch(/^data:image\/png;base64,/)
    expect(p.userStickerData.u2).toMatch(/^data:image\/svg\+xml;base64,/)
  })

  it('downloads when there is no folder at all', async () => {
    const names: string[] = []
    expect((await saveProject(book(), null, 'k', { getSticker: async () => null, download: (n) => { names.push(n) } })).target).toBe('download')
    expect(names).toEqual([PROJECT_FILE])
  })

  it('propagates a write failure', async () => {
    const f = { ...fakeFolder(true), writeFile: async () => { throw new Error('disk full') } }
    await expect(saveProject(book(), f, 'k', { getSticker: async () => null, download: () => {} })).rejects.toThrow('disk full')
  })
})

describe('restoreStickers', () => {
  it('stores embedded data URLs so the asset source finds them', async () => {
    const put: Record<string, Blob> = {}
    await restoreStickers('k', { u1: 'data:image/png;base64,AQID+g==' }, async (_k, id, b) => { put[id] = b })
    expect(put.u1.type).toBe('image/png')
    expect([...new Uint8Array(await put.u1.arrayBuffer())]).toEqual([1, 2, 3, 250])
  })

  it('skips entries that are not data URLs', async () => {
    const put: string[] = []
    await restoreStickers('k', { bad: 'http://example.com/x.png' }, async (_k, id) => { put.push(id) })
    expect(put).toEqual([])
  })
})

describe('readFolderProject', () => {
  it('is null when the folder has no travelbook.json', async () => {
    expect(await readFolderProject(fakeFolder(true))).toEqual({ kind: 'none' })
  })
  it('parses a good file', async () => {
    const r = await readFolderProject(fakeFolder(true, { [PROJECT_FILE]: JSON.stringify({ ...newBook('X', 'Y') }) }))
    expect(r.kind).toBe('ok')
  })
  it('reports a bad file instead of throwing', async () => {
    const r = await readFolderProject(fakeFolder(true, { [PROJECT_FILE]: '{nope' }))
    expect(r).toMatchObject({ kind: 'bad' })
    expect((r as { message: string }).message).toMatch(/not valid JSON/)
  })
})

describe('saveProject path safety', () => {
  const evil = (relPath: string): Book => ({ ...newBook('Goa', 'A'), userStickers: [{ id: 'u1', relPath }] })

  it('never writes where the file says: the path comes from the sticker id and image type', async () => {
    for (const bad of ['IMG_0001.JPG', 'travelbook.json', '../x.png', 'exports/a.pdf']) {
      const f = fakeFolder(true, { 'IMG_0001.JPG': 'real photo' })
      await saveProject(evil(bad), f, 'k', { getSticker: async () => png, download: () => {} })
      expect([...f.written.keys()].sort()).toEqual(['stickers/u1.png', PROJECT_FILE].sort())
    }
  })

  it('uses .svg for SVG images and skips types it does not know', async () => {
    const f = fakeFolder(true)
    await saveProject(evil('x'), f, 'k', { getSticker: async () => new Blob(['<svg/>'], { type: 'image/svg+xml' }), download: () => {} })
    expect([...f.written.keys()]).toContain('stickers/u1.svg')
    const g = fakeFolder(true)
    await saveProject(evil('x'), g, 'k', { getSticker: async () => new Blob(['x'], { type: 'text/html' }), download: () => {} })
    expect([...g.written.keys()]).toEqual([PROJECT_FILE])
  })

  it('skips the write when the same file (same size) is already there', async () => {
    const f = fakeFolder(true, { 'stickers/u1.png': new Blob([new Uint8Array(4)]) })
    await saveProject(evil('stickers/u1.png'), f, 'k', { getSticker: async () => png, download: () => {} })
    expect([...f.written.keys()]).toEqual([PROJECT_FILE])
  })

  it('writes under a suffixed name instead of replacing a different file, and records the new path', async () => {
    const f = fakeFolder(true, { 'stickers/u1.png': 'something else entirely' })
    const res = await saveProject(evil('stickers/u1.png'), f, 'k', { getSticker: async () => png, download: () => {} })
    // ...and returns it, so the book in memory (and its autosave) says the same as the file.
    expect(res.userStickers).toEqual([{ id: 'u1', relPath: 'stickers/u1-2.png' }])
    expect([...f.written.keys()].sort()).toEqual(['stickers/u1-2.png', PROJECT_FILE].sort())
    expect(parseProject(f.written.get(PROJECT_FILE) as string).book.userStickers).toEqual([{ id: 'u1', relPath: 'stickers/u1-2.png' }])
  })
})

describe('write guard on the folder layer', () => {
  function handleRoot() {
    const files = new Map<string, string>()
    const dir = (): any => ({
      kind: 'directory', name: 'T',
      async getDirectoryHandle() { return dir() },
      async getFileHandle(name: string) { return { createWritable: async () => ({ write: async () => { files.set(name, 'w') }, close: async () => {} }) } },
      async *values() {},
    })
    return { root: dir(), files }
  }
  it.each(['IMG_0001.JPG', 'sub/IMG.JPG', '../travelbook.json', 'exports/../IMG.JPG', 'exports/a/b.pdf', 'stickers/a/b.png', 'exports', 'travelbook.json/x', '', 'exports/'])('refuses to write %j', async (rel) => {
    const { root, files } = handleRoot()
    await expect(folderFromHandle(root, true).writeFile(rel, 'x')).rejects.toThrow(/may only write/)
    expect(files.size).toBe(0)
  })
  it.each(['travelbook.json', 'exports/Goa.pdf', 'stickers/u1.png'])('allows %s', async (rel) => {
    const { root, files } = handleRoot()
    await folderFromHandle(root, true).writeFile(rel, 'x')
    expect(files.size).toBe(1)
  })
})

describe('saveProject keeps the previous copy', () => {
  const OLD_AT = '2026-12-20T08:00:00Z'
  const oldBook = (): Book => ({ ...newBook('Goa', 'A'), title: 'Old title' })
  const oldText = (b: Book = oldBook()) => JSON.stringify({ ...b, savedAt: OLD_AT })
  const oldName = 'versions/' + versionFileName(new Date(OLD_AT))
  const nowBook = (): Book => ({ ...newBook('Goa', 'A'), title: 'New title' })

  it('writes the old text to versions/ before travelbook.json and before stickers', async () => {
    const order: string[] = []
    const f = { ...fakeFolder(true, { [PROJECT_FILE]: oldText() }), writeFile: async (rel: string) => { order.push(rel) } }
    const b: Book = { ...nowBook(), userStickers: [{ id: 'u1', relPath: 'stickers/u1.png' }] }
    const out = await saveProject(b, f, 'k', { getSticker: async () => png })
    expect(order[0]).toBe(oldName)
    expect(order.indexOf(oldName)).toBeLessThan(order.indexOf('stickers/u1.png'))
    expect(order[order.length - 1]).toBe(PROJECT_FILE)
    expect(out.versionWarning).toBeUndefined()
  })
  it('the copy holds the old text exactly', async () => {
    const f = fakeFolder(true, { [PROJECT_FILE]: oldText() })
    await saveProject(nowBook(), f, 'k')
    expect(f.written.get(oldName)).toBe(oldText())
  })
  it('keeps no copy when only savedAt differs', async () => {
    const f = fakeFolder(true, { [PROJECT_FILE]: oldText(nowBook()) })
    await saveProject(nowBook(), f, 'k')
    expect([...f.written.keys()]).toEqual([PROJECT_FILE])
  })
  it('keeps no copy when a book built in this session (layout, style) is saved twice unchanged', async () => {
    const items: MediaItem[] = Array.from({ length: 12 }, (_, i) => ({
      id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 4)}T1${i % 4}:00:00`,
      camera: 'cam', orientation: 1, width: i % 2 ? 4000 : 3000, height: i % 2 ? 3000 : 4000,
    }))
    const base = { ...newBook('Goa', 'A'), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: items.map((i) => i.id) }
    const built = applyStyle('vintage')(autoLayout(base, items))
    const first = fakeFolder(true)
    await saveProject(built, first, 'k')
    const text = first.written.get(PROJECT_FILE) as string
    const second = fakeFolder(true, { [PROJECT_FILE]: text })
    await saveProject(built, second, 'k')
    expect([...second.written.keys()]).toEqual([PROJECT_FILE])
    expect(sameBook(parseProject(text).book, built)).toBe(true)
  })
  it('keeps no copy when there is no travelbook.json yet', async () => {
    const f = fakeFolder(true)
    await saveProject(nowBook(), f, 'k')
    expect([...f.written.keys()]).toEqual([PROJECT_FILE])
  })
  it('copies a file that does not parse, named by now', async () => {
    const f = fakeFolder(true, { [PROJECT_FILE]: '{ not json' })
    await saveProject(nowBook(), f, 'k')
    const copies = [...f.written.keys()].filter((k) => k.startsWith('versions/'))
    expect(copies).toHaveLength(1)
    expect(VERSION_FILE.test(copies[0].slice(9))).toBe(true)
    expect(f.written.get(copies[0])).toBe('{ not json')
  })
  it('keeps the newest 10 and removes only the oldest matching names', async () => {
    const files: Record<string, string> = { [PROJECT_FILE]: oldText(), 'versions/notes.txt': 'n' }
    for (let d = 1; d <= 11; d++) files[`versions/travelbook 2026-12-${String(d).padStart(2, '0')} 080000.json`] = '{}'
    const f = fakeFolder(true, files)
    await saveProject(nowBook(), f, 'k')
    // the fake does not add the written copy to its list; 11 listed -> the oldest one goes
    expect(f.removed).toEqual(['travelbook 2026-12-01 080000.json'])
  })
  it('a failing copy still writes travelbook.json and reports a warning', async () => {
    const f = fakeFolder(true, { [PROJECT_FILE]: oldText() })
    const inner = f.writeFile
    f.writeFile = async (rel, data) => { if (rel.startsWith('versions/')) throw new Error('disk full'); return inner(rel, data) }
    const out = await saveProject(nowBook(), f, 'k')
    expect(out.versionWarning).toContain('disk full')
    expect(f.written.has(PROJECT_FILE)).toBe(true)
    expect(f.removed).toEqual([])
  })
  it('a read-only folder never lists, copies or removes', async () => {
    const f = fakeFolder(false, { [PROJECT_FILE]: oldText() })
    const out = await saveProject(nowBook(), f, 'k', { download: () => {} })
    expect(f.listed.n).toBe(0)
    expect(f.removed).toEqual([])
    expect(out.versionWarning).toBeUndefined()
  })
})
