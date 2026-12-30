// What a build says of itself: its files with their hashes, and folders named after their contents.
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { isWithdrawn, listFiles, publicFolders, versionOf } from '../../scripts/offline-release'

let dir: string
const put = (path: string, data: string | Buffer) => { mkdirSync(join(dir, path, '..'), { recursive: true }); writeFileSync(join(dir, path), data) }
const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'tb-release-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('names each folder after what is in it, so that a change gives it another address', () => {
  put('fonts/a.ttf', 'a'); put('stickers/x.svg', 'x'); put('favicon.svg', 'mark')
  const one = publicFolders(dir)
  expect(Object.keys(one)).toEqual(['fonts', 'stickers'])
  expect(one.fonts).toMatch(/^fonts-[0-9a-f]{8}$/)
  put('fonts/a.ttf', 'b')
  const two = publicFolders(dir)
  expect(two.fonts).not.toBe(one.fonts); expect(two.stickers).toBe(one.stickers)
  put('fonts/c.ttf', 'a')
  expect(publicFolders(dir).fonts).not.toBe(two.fonts)
})

it('lists every file but the worker and the picture for shared links, the page without its name, with what it takes to download', () => {
  put('index.html', 'page'); put('preview.png', 'for other sites'); put('sw.js', 'worker'); put('assets/a.js', 'a'.repeat(5000)); put('p/x.jpg', Buffer.from([1, 2, 3]))
  const files = listFiles(dir)
  expect(files.map((f) => f[0])).toEqual(['', 'assets/a.js', 'p/x.jpg'])
  expect(files[0]).toEqual(['', 4, sha('page')])
  expect(files[1][1]).toBeLessThan(100) // sent packed
  expect(files[2][1]).toBe(3)
})

it('refuses names the worker would not recognise', () => {
  put('index.html', 'page'); put('a b.js', 'x'); expect(() => listFiles(dir)).toThrow('a b.js')
  put('Fonts/a.ttf', 'x'); expect(() => publicFolders(dir)).toThrow('Fonts')
})

it('knows a packed file also as a server may unpack it', () => {
  const gz = gzipSync('places')
  put('index.html', 'page'); put('p/x.gz', gz)
  expect(listFiles(dir)[1].slice(2)).toEqual([sha(gz), sha('places')])
})

it('leaves out what is there only for pages of before', () => {
  put('index.html', 'page'); put('fonts/a.ttf', 'x'); put('fonts-0000aaaa/a.ttf', 'x')
  expect(listFiles(dir, ['fonts']).map((f) => f[0])).toEqual(['', 'fonts-0000aaaa/a.ttf'])
})

it('is withdrawn by 1 only; a word it does not know stops the build', () => {
  expect(isWithdrawn('1')).toBe(true)
  for (const off of [undefined, '', '0']) expect(isWithdrawn(off)).toBe(false)
  for (const odd of ['true', 'no', ' 1']) expect(() => isWithdrawn(odd)).toThrow('WITHDRAW_OFFLINE')
})

it('gives the same version to the same files, and another when any byte differs', () => {
  put('index.html', 'page'); put('assets/a.js', 'a')
  const v = versionOf(listFiles(dir))
  expect(versionOf(listFiles(dir))).toBe(v); expect(v).toMatch(/^[0-9a-f]{16}$/)
  put('index.html', 'pagf')
  expect(versionOf(listFiles(dir))).not.toBe(v)
})
