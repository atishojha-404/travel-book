import { describe, expect, it } from 'vitest'
import { newBook, type Book } from '../../src/core/model'
import { parseProject } from '../../src/core/serialize'
import type { TripFolder } from '../../src/platform/folder'
import { PROJECT_FILE, readFolderProject, restoreStickers, saveProject } from '../../src/platform/project'

function fakeFolder(canWrite: boolean, files: Record<string, string | Blob> = {}): TripFolder & { written: Map<string, Blob | string> } {
  const written = new Map<string, Blob | string>()
  return {
    name: 'Trip', canWrite, written,
    async *list() { for (const [relPath, d] of Object.entries(files)) yield { relPath, size: 1, file: async () => (typeof d === 'string' ? new File([d], relPath) : (d as File)) } },
    async readText(rel) { const d = files[rel]; return typeof d === 'string' ? d : null },
    async writeFile(rel, data) { if (!canWrite) throw new Error('ro'); written.set(rel, data) },
  }
}
const book = (): Book => ({ ...newBook('Goa', 'A'), userStickers: [{ id: 'u1', relPath: 'stickers/u1.png' }, { id: 'u2', relPath: 'stickers/u2.svg' }] })
const png = new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'image/png' })

describe('saveProject', () => {
  it('writes travelbook.json into a writable folder and copies IndexedDB-only stickers next to it', async () => {
    const f = fakeFolder(true)
    const where = await saveProject(book(), f, 'k', { getSticker: async (_k, id) => (id === 'u1' ? png : null), download: () => { throw new Error('no download') } })
    expect(where).toBe('folder')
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
    expect(where).toBe('download')
    await new Promise((r) => setTimeout(r, 0))
    expect(got!.name).toBe(PROJECT_FILE)
    const p = parseProject(got!.text)
    expect(p.userStickerData).toEqual({ u1: 'data:image/png;base64,AQID+g==' })
  })

  it('downloads when there is no folder at all', async () => {
    const names: string[] = []
    expect(await saveProject(book(), null, 'k', { getSticker: async () => null, download: (n) => { names.push(n) } })).toBe('download')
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
