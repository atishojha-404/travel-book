import { describe, expect, test } from 'vitest'
import { folderFromFiles, folderKey, ReadOnlyFolder } from '../../src/platform/folder'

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

  test('writeFile throws because the fallback is read-only', async () => {
    await expect(folderFromFiles(files).writeFile('a.txt', 'x')).rejects.toBeInstanceOf(ReadOnlyFolder)
  })
})

test('folderKey = name + file count + total bytes', () => {
  expect(folderKey('Langtang', [{ size: 10 }, { size: 5 }])).toBe('Langtang|2|15')
})
