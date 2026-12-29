import { describe, expect, test, vi } from 'vitest'
import { assertAppWritePath, folderFromFiles, folderFromHandle, folderKey, ReadOnlyFolder, versionFileName } from '../../src/platform/folder'
import { scanFolder } from '../../src/platform/scan'

function dirFile(path: string, body = 'x'): File {
  const f = new File([body], path.split('/').pop()!)
  Object.defineProperty(f, 'webkitRelativePath', { value: path })
  return f
}

describe('folderFromFiles (<input webkitdirectory> fallback)', () => {
  const files = [dirFile('Langtang/IMG_1.HEIC', 'abc'), dirFile('Langtang/day2/IMG_2.JPG', 'de'), dirFile('Langtang/travelbook.json', '{"version":1}')]

  test('names the folder and lists paths relative to it', async () => {
    const f = folderFromFiles(files)
    expect(f.name).toBe('Langtang')
    expect(f.canWrite).toBe(false)
    const listed = []
    for await (const e of f.list()) listed.push([e.relPath, e.size])
    expect(listed).toEqual([['IMG_1.HEIC', 3], ['day2/IMG_2.JPG', 2], ['travelbook.json', 13]])
  })

  test('readText finds files by relative path, null when missing', async () => {
    const f = folderFromFiles(files)
    expect(await f.readText('travelbook.json')).toBe('{"version":1}')
    expect(await f.readText('nope.json')).toBeNull()
  })

  test('getFile finds one file by relative path without listing the folder, null when missing', async () => {
    const f = folderFromFiles(files)
    expect(await (await f.getFile('day2/IMG_2.JPG'))!.text()).toBe('de')
    expect(await f.getFile('nope.jpg')).toBeNull()
  })

  test('writeFile throws because the fallback is read-only', async () => {
    await expect(folderFromFiles(files).writeFile('a.txt', 'x')).rejects.toBeInstanceOf(ReadOnlyFolder)
  })
})

test('folderKey = name + file count + total bytes', () => {
  expect(folderKey('Langtang', [{ size: 10 }, { size: 5 }])).toBe('Langtang|2|15')
})

// ---- File System Access path with fake handles -----------------------------------------------------

type FakeEntry = { kind: 'file'; name: string; getFile(): Promise<File> } | FakeDir
interface FakeDir { kind: 'directory'; name: string; values(): AsyncIterable<FakeEntry> }

function fdir(name: string, entries: FakeEntry[]): FakeDir {
  return { kind: 'directory', name, async *values() { yield* entries } }
}
function ffile(name: string, body: string | Error): FakeEntry {
  return { kind: 'file', name, getFile: async () => { if (body instanceof Error) throw body; return new File([body], name) } }
}

describe('folderFromHandle', () => {
  test('getFile walks the handles straight to the file; null when it is not there', async () => {
    const lookups: string[] = []
    const dir = (name: string, entries: Record<string, FakeEntry>): any => ({
      kind: 'directory', name,
      async *values() { throw new Error('getFile must not list the folder') },
      async getDirectoryHandle(n: string) { lookups.push(n); const e = entries[n]; if (!e || e.kind !== 'directory') throw new DOMException('x', 'NotFoundError'); return e },
      async getFileHandle(n: string) { lookups.push(n); const e = entries[n]; if (!e || e.kind !== 'file') throw new DOMException('x', 'NotFoundError'); return e },
    })
    const root = dir('Trip', { stickers: dir('stickers', { 'u.png': ffile('u.png', 'png') }) })
    const f = folderFromHandle(root, true)
    expect(await (await f.getFile('stickers/u.png'))!.text()).toBe('png')
    expect(lookups).toEqual(['stickers', 'u.png'])
    expect(await f.getFile('stickers/none.png')).toBeNull()
    expect(await f.getFile('nodir/x.png')).toBeNull()
  })

  test('a listing where one entry getFile() throws still yields the other entries', async () => {
    const root = fdir('Trip', [ffile('a.jpg', 'aa'), ffile('bad.jpg', new DOMException('gone', 'NotReadableError')), fdir('d', [ffile('c.heic', 'ccc')])])
    const f = folderFromHandle(root as unknown as FileSystemDirectoryHandle, true)
    const listed: [string, number][] = []
    const failed: string[] = []
    for await (const e of f.list()) {
      listed.push([e.relPath, e.size])
      await e.file().catch(() => failed.push(e.relPath))
    }
    expect(listed).toEqual([['a.jpg', 2], ['bad.jpg', 0], ['d/c.heic', 3]])
    expect(failed).toEqual(['bad.jpg']) // the bad entry surfaces as a failure when read
  })
})

describe('scanFolder', () => {
  test('skips a file whose file() rejects and records it as a failure', async () => {
    const root = fdir('Trip', [ffile('IMG_1.JPG', 'x'), ffile('IMG_2.HEIC', new DOMException('gone', 'NotReadableError')), ffile('IMG_3.dng', 'y'), ffile('clip.MOV', 'z')])
    const folder = folderFromHandle(root as unknown as FileSystemDirectoryHandle, true)
    const fakeExif = async () => ({ takenAt: '2024-11-02T08:00:00', camera: 'Cam', orientation: 1, width: 4, height: 3 })
    const r = await scanFolder(folder, fakeExif)
    expect(r.items.map((i) => [i.id, i.kind])).toEqual([['IMG_1.JPG', 'jpg'], ['IMG_3.dng', 'dng']])
    expect(r.items[0].takenAt).toBe('2024-11-02T08:00:00')
    expect(r.failures).toEqual([{ id: 'IMG_2.HEIC', kind: 'heic', error: 'NotReadableError: gone' }])
    expect(r.key).toBe('Trip|3|2') // photos only: the .MOV is not part of the key
    expect(r.files.get('IMG_1.JPG')?.relPath).toBe('IMG_1.JPG')
  })

  test('an empty photo below a folder is left out and told of apart; one in the trip folder itself is not', async () => {
    const root = fdir('Trip', [ffile('a.jpg', ''), fdir('Ravi', [ffile('b.jpg', ''), ffile('c.jpg', 'c'), ffile('d.jpg', new DOMException('gone', 'NotReadableError'))])])
    const r = await scanFolder(folderFromHandle(root as unknown as FileSystemDirectoryHandle, true))
    expect(r.items.map((i) => i.id)).toEqual(['a.jpg', 'Ravi/c.jpg'])
    expect([r.empty.map((f) => f.id), r.failures.map((f) => f.id), r.key]).toEqual([['Ravi/b.jpg'], ['Ravi/d.jpg'], 'Trip|4|1'])
  })

  test('a photo whose EXIF cannot be read is kept with empty metadata', async () => {
    const folder = folderFromFiles([dirFile('T/a.jpg', 'x')])
    const r = await scanFolder(folder, async () => { throw new Error('bad exif') })
    expect(r.items).toMatchObject([{ id: 'a.jpg', takenAt: null, width: 0 }])
    expect(r.failures).toEqual([])
  })
})

describe('scanFolder progress', () => {
  test('reports listing then reading, ending at done === total, even when a file fails', async () => {
    const root = fdir('Trip', [ffile('a.jpg', 'x'), ffile('b.jpg', new DOMException('gone', 'NotReadableError')), ffile('c.jpg', 'y'), ffile('notes.txt', 'n')])
    const folder = folderFromHandle(root as unknown as FileSystemDirectoryHandle, true)
    const calls: [string, number, number | null][] = []
    await scanFolder(folder, async () => ({ takenAt: null, camera: null, orientation: 1, width: 1, height: 1 }), (ph, done, total) => calls.push([ph, done, total]))
    expect(calls.at(-1)).toEqual(['reading', 3, 3])
    expect(calls.filter(([ph]) => ph === 'listing').every(([, , t]) => t === null)).toBe(true)
    expect(calls.filter(([ph]) => ph === 'listing').at(-1)?.[1]).toBe(3) // the .txt is not counted
    expect(calls.find(([ph]) => ph === 'reading')).toEqual(['reading', 0, 3])
    const reads = calls.filter(([ph]) => ph === 'reading').map(([, d]) => d)
    expect(reads).toEqual([...reads].sort((a, b) => a - b))
  })
})

describe('scanFolder key', () => {
  const photo = dirFile('Trip/IMG_1.JPG', 'abc')
  const noExif = async () => ({ takenAt: null, camera: null, orientation: 1, width: 1, height: 1 })

  test('ignores files the app writes itself, so saving does not change the folder key', async () => {
    const before = await scanFolder(folderFromFiles([photo]), noExif)
    const after = await scanFolder(folderFromFiles([
      photo, dirFile('Trip/travelbook.json', '{"version":1}'), dirFile('Trip/travelbook.json.tmp', 'x'),
      dirFile('Trip/exports/a.pdf', 'pdf'), dirFile('Trip/stickers/u.png', 'png'),
    ]), noExif)
    expect(after.key).toBe(before.key)
  })

  test('does not scan the app\'s own images (uploaded stickers, exported PNGs) as trip photos or videos', async () => {
    const r = await scanFolder(folderFromFiles([
      photo, dirFile('Trip/stickers/u.png', 'png'), dirFile('Trip/exports/p1.png', 'png'), dirFile('Trip/exports/clip.mov', 'mov'),
    ]), noExif)
    expect(r.items.map((i) => i.relPath)).toEqual(['IMG_1.JPG'])
    expect(r.videos).toEqual([])
  })

  test('only photos count: OS clutter, sidecars and videos never change the key', async () => {
    const before = await scanFolder(folderFromFiles([photo]), noExif)
    const after = await scanFolder(folderFromFiles([
      photo, dirFile('Trip/.DS_Store', 'finder'), dirFile('Trip/Thumbs.db', 'win'), dirFile('Trip/desktop.ini', 'ini'),
      dirFile('Trip/IMG_1.AAE', 'sidecar'), dirFile('Trip/clip.MOV', 'video'), dirFile('Trip/._IMG_1.JPG', 'appledouble'),
      dirFile('Trip/.hidden/IMG_9.JPG', 'hidden'),
    ]), noExif)
    expect(after.key).toBe(before.key)
  })
})


describe('versions/ in the trip folder', () => {
  const V = 'versions/travelbook 2026-12-21 094100.json'
  test('the write rule allows exactly one matching file under versions/', () => {
    expect(() => assertAppWritePath(V)).not.toThrow()
    for (const bad of ['versions/notes.txt', 'versions/a/travelbook 2026-12-21 094100.json', 'versions/../travelbook.json', 'versions/..', 'versions\\travelbook 2026-12-21 094100.json']) {
      expect(() => assertAppWritePath(bad)).toThrow(/versions\//)
    }
  })
  test('versionFileName uses local time', () => {
    expect(versionFileName(new Date(2026, 11, 21, 9, 41, 0))).toBe('travelbook 2026-12-21 094100.json')
  })
  test('a read-only folder lists matching files newest first and refuses to remove', async () => {
    const f = folderFromFiles([
      dirFile('T/IMG.jpg'), dirFile('T/versions/travelbook 2026-12-20 080000.json'), dirFile('T/versions/travelbook 2026-12-21 094100.json'),
      dirFile('T/versions/notes.txt'), dirFile('T/versions/a/travelbook 2026-12-22 080000.json'),
    ])
    expect(await f.listVersionFiles()).toEqual(['travelbook 2026-12-21 094100.json', 'travelbook 2026-12-20 080000.json'])
    await expect(f.removeVersionFile('travelbook 2026-12-21 094100.json')).rejects.toBeInstanceOf(ReadOnlyFolder)
    await expect(f.removeVersionFile('notes.txt')).rejects.toThrow()
  })
  test('the File System Access folder lists without creating versions/, and removes only matching names', async () => {
    const created: unknown[] = []
    const removed: string[] = []
    const vdir: any = { ...fdir('versions', [ffile('travelbook 2026-12-20 080000.json', 'a'), ffile('notes.txt', 'n'), ffile('travelbook 2026-12-21 094100.json', 'b'), fdir('sub', [])]), async removeEntry(n: string) { removed.push(n) } }
    const withDir: any = { ...fdir('Trip', []), async getDirectoryHandle(n: string, o?: unknown) { created.push(o); if (n !== 'versions') throw new DOMException('x', 'NotFoundError'); return vdir } }
    const without: any = { ...fdir('Trip', []), async getDirectoryHandle(_n: string, o?: unknown) { created.push(o); throw new DOMException('x', 'NotFoundError') } }
    const f = folderFromHandle(withDir, true)
    expect(await f.listVersionFiles()).toEqual(['travelbook 2026-12-21 094100.json', 'travelbook 2026-12-20 080000.json'])
    await f.removeVersionFile('travelbook 2026-12-20 080000.json')
    expect(removed).toEqual(['travelbook 2026-12-20 080000.json'])
    await expect(f.removeVersionFile('../travelbook.json')).rejects.toThrow()
    await expect(f.removeVersionFile('notes.txt')).rejects.toThrow()
    expect(removed).toHaveLength(1)
    expect(await folderFromHandle(without, true).listVersionFiles()).toEqual([])
    expect(created.every((o) => o === undefined || !(o as { create?: boolean }).create)).toBe(true)
    await expect(folderFromHandle(withDir, false).removeVersionFile('travelbook 2026-12-20 080000.json')).rejects.toBeInstanceOf(ReadOnlyFolder)
  })
  test('files in versions/ are not photos and do not change the folder key', async () => {
    const photo = dirFile('Trip/IMG_1.JPG', 'abc')
    const noExif = async () => ({ takenAt: null, camera: null, orientation: 1, width: 1, height: 1 })
    const before = await scanFolder(folderFromFiles([photo]), noExif)
    const after = await scanFolder(folderFromFiles([photo, dirFile('Trip/versions/travelbook 2026-12-21 094100.json', '{}')]), noExif)
    expect(after.key).toBe(before.key)
    expect(after.items.map((i) => i.relPath)).toEqual(['IMG_1.JPG'])
  })
})

describe('a folder downloaded from Google Photos', () => {
  const none = { takenAt: null, camera: null, orientation: 1, width: 1, height: 1 }
  const json = (o: object) => JSON.stringify(o)
  const T = { photoTakenTime: { timestamp: '1730780100' }, creationTime: { timestamp: '1735689600' }, geoData: { latitude: 27.7, longitude: 85.3, altitude: 0 } }
  const scan = (files: File[], exif = async () => none as Awaited<ReturnType<typeof import('../../src/core/media').readExif>>) => scanFolder(folderFromFiles(files), exif)

  test('its JSON files fill in the date and place a photo has not, across parts unpacked side by side', async () => {
    const r = await scan([dirFile('T/one/Takeout/Google Fotos/Goa/a.jpg.suppl.json', json(T)), dirFile('T/two/Takeout/Google Fotos/Goa/a.jpg')])
    expect(r.items).toMatchObject([{ takenAt: null, google: { utc: 1730780100000 }, gps: [27.7, 85.3] }])
  })
  test('what the photo says itself is left as it is, and then the file is not even read', async () => {
    const j = dirFile('T/a.jpg.json', json(T)), read = vi.spyOn(j, 'text')
    const own = { ...none, takenAt: '2024-01-01T10:00:00', gps: [1, 2] as [number, number] }
    const r = await scan([dirFile('T/a.jpg'), j], async () => own)
    expect(r.items[0]).toEqual({ id: 'a.jpg', relPath: 'a.jpg', size: 1, kind: 'jpg', ...own })
    expect(read).not.toHaveBeenCalled()
    expect((await scan([dirFile('T/a.jpg'), j], async () => ({ ...none, takenAt: '2024-01-01T10:00:00' }))).items[0]).toMatchObject({ takenAt: '2024-01-01T10:00:00', gps: [27.7, 85.3] })
  })
  test('broken or huge ones do no harm', async () => {
    const huge = dirFile('T/b.jpg.json', json(T)); Object.defineProperty(huge, 'size', { value: 2 ** 21 })
    const r = await scan([dirFile('T/a.jpg'), dirFile('T/a.jpg.json', '{"photo'), dirFile('T/b.jpg'), huge])
    expect(r.items.map((i) => 'google' in i || 'gps' in i)).toEqual([false, false])
    expect(r.failures).toEqual([])
  })
  test('an edited copy stands in for its original, unless it cannot be read; the key is as before', async () => {
    const files = [dirFile('T/a.jpg'), dirFile('T/a-edited.jpg'), dirFile('T/a.jpg.json', json(T)), dirFile('T/a.MP4'), dirFile('T/b.MP4')]
    const r = await scan(files)
    expect(r.items.map((i) => [i.id, i.standIn])).toEqual([['a-edited.jpg', undefined], ['a.jpg', 'a-edited.jpg']])
    expect([r.videos, r.key]).toEqual([['b.MP4'], 'T|2|2'])
    const broken = folderFromFiles(files), list = broken.list.bind(broken)
    broken.list = async function* () { for await (const e of list()) yield e.relPath === 'a-edited.jpg' ? { ...e, file: async () => { throw new Error('gone') } } : e }
    expect((await scanFolder(broken, async () => none)).items).toMatchObject([{ id: 'a.jpg' }])
    expect((await scanFolder(broken, async () => none)).items[0].standIn).toBeUndefined()
  })
  test('zips in it are counted', async () => {
    expect((await scan([dirFile('T/takeout-001.zip')])).zips).toBe(1)
  })
})
