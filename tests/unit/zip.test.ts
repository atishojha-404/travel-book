// Reading a zip from a file, a piece at a time.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { zipSync } from 'fflate'
import { ZipError, openEntry, readZip, type ZipEntry } from '../../src/platform/zip'
import { makeZip, zipFile, type Entry } from '../fixtures/zip'

afterEach(() => vi.unstubAllGlobals())
const list = async (f: Blob) => { const out: ZipEntry[] = []; await readZip(f, (e) => out.push(e)); return out }
const text = async (f: Blob, e: ZipEntry) => (await openEntry(f, e)).text()
const why = async (f: Blob) => { try { await list(f); return 'read' } catch (e) { if (!(e instanceof ZipError)) throw e; return e.why } }
const TWO: Entry[] = [{ name: 'Goa/a.jpg', data: 'stored' }, { name: 'Goa/b.jpg', data: 'x'.repeat(5000), deflate: true }]
const noise = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7919 + (i >> 3)) % 251)

describe('readZip', () => {
  test.each([['plain', {}], ['Zip64', { zip64: true }], ['Zip64 with the short fields filled in too', { zip64: 'both' as const }], ['the same with something before it', { zip64: 'both' as const, before: noise(300) }], ['with a comment', { comment: 'PK\x05\x06 made by hand' }], ['with something before it', { before: noise(300) }], ['with a few bytes after it', { after: noise(20) }]])('%s', async (_n, o) => {
    const f = zipFile('z.zip', TWO, o), all = await list(f)
    expect(all.map((e) => [e.path, e.size])).toEqual([['Goa/a.jpg', 6], ['Goa/b.jpg', 5000]])
    expect([await text(f, all[0]), (await text(f, all[1])).length]).toEqual(['stored', 5000])
  })
  test('one made by another program', async () => {
    const f = new Blob([zipSync({ 'a/b.txt': new TextEncoder().encode('hello '.repeat(99)), 'ü.txt': new Uint8Array([65]) }) as Uint8Array<ArrayBuffer>])
    const all = await list(f)
    expect(all.map((e) => e.path)).toEqual(['a/b.txt', 'ü.txt'])
    expect(await text(f, all[0])).toBe('hello '.repeat(99))
  })
  test('names in UTF-8, said or not, and others as they come', async () => {
    const f = zipFile('z.zip', [{ name: 'गोवा/फोटो.jpg' }, { name: 'été.jpg', notUtf8: true }, { name: Uint8Array.from([0x61, 0xe9, 0x2e, 0x6a, 0x70, 0x67]), notUtf8: true }])
    expect((await list(f)).map((e) => e.path)).toEqual(['गोवा/फोटो.jpg', 'été.jpg', 'aé.jpg'])
  })
  test('odd paths come out as plain ones; folders and links are left out', async () => {
    const names = ['/abs/a.jpg', '../../b.jpg', 'x\\y\\c.jpg', 'a/./b//d.jpg', 'folder/', 'nul\0l.jpg', '..', '']
    const f = zipFile('z.zip', [...names.map((name) => ({ name })), { name: 'link.jpg', data: '/etc/passwd', mode: 0o120777 }])
    expect((await list(f)).map((e) => e.path)).toEqual(['abs/a.jpg', 'b.jpg', 'x/y/c.jpg', 'a/b/d.jpg', 'nul l.jpg'])
  })
  test('only the list at the end is read, in pieces, however large the photos', async () => {
    const f = zipFile('z.zip', Array.from({ length: 30_000 }, (_, i) => ({ name: `Takeout/Google Photos/Photos from 2024/IMG_${i}.jpg`, data: i ? '' : noise(3_000_000) })))
    const slice = vi.spyOn(f, 'slice'), whole = vi.spyOn(f, 'arrayBuffer')
    expect((await list(f)).length).toBe(30_000)
    expect(whole).not.toHaveBeenCalled()
    for (const [from, to] of slice.mock.calls) { expect(to! - from!).toBeLessThanOrEqual(1 << 21); expect(from).toBeGreaterThan(2_000_000) }
  })
  test.each<[string, () => Blob, string]>([
    ['an empty file', () => new Blob([]), 'not-zip'],
    ['a photo', () => new Blob([noise(5000)]), 'not-zip'],
    ['the first half of one', () => { const z = makeZip([{ name: 'a.jpg', data: noise(9000) }]); return new Blob([z.slice(0, 5000)]) }, 'damaged'],
    ['one whose list is garbage', () => { const z = makeZip([{ name: 'a.jpg', data: 'x' }, { name: 'b.jpg', data: 'x' }]); z[z.length - 22 - 40] = 7; z.fill(9, z.length - 22 - 51, z.length - 22 - 45); return new Blob([z]) }, 'damaged'],
    ['one whose list would start before the file does', () => { const z = makeZip(TWO); new DataView(z.buffer).setUint32(z.length - 6, z.length, true); return new Blob([z]) }, 'damaged'],
    ['a part of a split zip', () => new Blob([makeZip(TWO, { disks: 1 })]), 'split'],
    ['one that says a photo is larger than the zip', () => new Blob([makeZip([{ name: 'a.jpg', data: 'x', says: { packed: 5e8, size: 5e8 } }])]), 'damaged'],
    ['many photos made of the same bytes', () => new Blob([makeZip(Array.from({ length: 50 }, (_, i) => ({ name: `${i}.jpg`, data: i ? '' : noise(3000), says: { at: 0, packed: 3000, size: 3000 } })))]), 'damaged'],
  ])('%s is refused', async (_n, make, reason) => expect(await why(make())).toBe(reason))
  test('a gzip is told from something else', async () => {
    expect(await why(new Blob([Uint8Array.from([0x1f, 0x8b, 8, 0, ...noise(300)])]))).toBe('gzip')
  })
  test('more entries than anyone has photos', async () => {
    await expect(readZip(zipFile('z.zip', Array.from({ length: 12 }, () => ({ name: 'a.jpg' }))), () => {}, undefined, 10)).rejects.toMatchObject({ why: 'too-many' })
  })
})

describe('openEntry', () => {
  const open = async (e: Entry) => { const f = zipFile('z.zip', [{ name: 'first.jpg', data: 'first' }, e]); return openEntry(f, (await list(f))[1]) }
  test('a stored photo is a part of the zip, not a copy in memory', async () => {
    const f = zipFile('z.zip', [{ name: 'a.jpg', data: noise(100_000) }]), [e] = await list(f), read = vi.spyOn(Blob.prototype, 'arrayBuffer')
    const got = await openEntry(f, e)
    expect(got.size).toBe(100_000)
    expect(read).toHaveBeenCalledTimes(1) // the 30 bytes before it
    read.mockRestore()
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(noise(100_000))
  })
  test('unpacks without the browser\'s help, where it has none', async () => {
    vi.stubGlobal('DecompressionStream', class { constructor() { throw new TypeError('Unsupported compression format') } })
    const data = noise(400_000)
    expect(new Uint8Array(await (await open({ name: 'b.jpg', data, deflate: true })).arrayBuffer())).toEqual(data)
    vi.stubGlobal('DecompressionStream', undefined)
    expect((await open({ name: 'b.jpg', data, deflate: true })).size).toBe(data.length)
  })
  for (const helped of [true, false]) {
    describe(helped ? 'with DecompressionStream' : 'without', () => {
      const go = (e: Entry) => { if (!helped) vi.stubGlobal('DecompressionStream', undefined); return open(e) }
      test.each<[string, Entry, string]>([
        ['one that gives more than it says', { name: 'b.jpg', data: new Uint8Array(3_000_000), deflate: true, says: { size: 1000 } }, 'damaged'],
        ['one that gives less', { name: 'b.jpg', data: 'abc', deflate: true, says: { size: 4 } }, 'damaged'],
        ['garbage', { name: 'b.jpg', data: Uint8Array.from([255, 255, 255, 255, 1, 2, 3]), says: { method: 8, size: 100 } }, 'damaged'],
        ['a bomb by its own word', { name: 'b.jpg', data: new Uint8Array(1000), deflate: true, says: { size: 900_000_000 } }, 'too-large'],
        ['one larger than any photo, though it could be true', { name: 'b.jpg', data: randomBytes(3_000_000), deflate: true, says: { size: 500_000_001 } }, 'too-large'],
        ['a locked one', { name: 'b.jpg', data: 'abc', says: { flags: 1 } }, 'locked'],
        ['another way of packing', { name: 'b.jpg', data: 'abc', says: { method: 93 } }, 'method'],
        ['a stored one of two sizes', { name: 'b.jpg', data: 'abc', says: { size: 5 } }, 'damaged'],
        ['one that is not where it is said to be', { name: 'b.jpg', data: 'abc', says: { at: 7 } }, 'damaged'],
      ])('refuses %s', async (_n, e, reason) => { await expect(go(e)).rejects.toMatchObject({ why: reason }) })
    })
  }
  test('has the time it was last changed', async () => {
    expect(new Date((await open({ name: 'b.jpg', data: 'x', modified: new Date(2023, 4, 6, 7, 8, 10) })).lastModified)).toEqual(new Date(2023, 4, 6, 7, 8, 10))
  })
})
