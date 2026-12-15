import { beforeEach, describe, expect, test, vi } from 'vitest'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { asyncChecks, clearLumaCache, meanLuma, type DecodePixels } from '../../src/ui/printCheckAsync'
import type { AssetSource } from '../../src/ui/assets'

type PhotoEl = Extract<Element, { type: 'photo' }>
const FULL = { x: 0, y: 0, w: 1, h: 1 }
const photo = (id: string, photoId: string, extra: Partial<PhotoEl> = {}): PhotoEl =>
  ({ id, type: 'photo', box: { x: 50, y: 50, w: 100, h: 100 }, rotation: 0, photoId, crop: FULL, frame: 'none', ...extra })
const sticker = (id: string, stickerId: string): Element =>
  ({ id, type: 'sticker', box: { x: 10, y: 10, w: 20, h: 20 }, rotation: 0, stickerId })
const page = (id: string, kind: Page['kind'], elements: Element[] = [], extra: Partial<Page> = {}): Page =>
  ({ id, kind, background: 'plain', elements, ...extra })

const names = ['a', 'b', 'c']
function book(pages: Page[], extra: Partial<Book> = {}): Book {
  return { ...newBook('T', 'A'), photos: names.map((n) => ({ id: n, relPath: `trip/${n}.jpg`, size: 1, takenAt: null })), pages, ...extra }
}
const assets = (urls: Record<string, string | null> = {}, stickers: Record<string, string | null> = {}) => {
  const photoUrl = vi.fn(async (id: string) => (id in urls ? urls[id] : `url:${id}`))
  const userStickerUrl = vi.fn(async (id: string) => (id in stickers ? stickers[id] : `s:${id}`))
  return { photoUrl, userStickerUrl, saveUserSticker: vi.fn() } as unknown as AssetSource & { photoUrl: typeof photoUrl; userStickerUrl: typeof userStickerUrl }
}
/** Decodes `url:<id>` to a flat grey of the given luma. */
const decodeAt = (luma: Record<string, number>): DecodePixels => async (url) => {
  const v = Math.round((luma[url.slice(4)] ?? 0.5) * 255)
  return new Uint8ClampedArray([v, v, v, 255])
}

describe('meanLuma', () => {
  test('white, black and red', () => {
    expect(meanLuma(new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]))).toBeCloseTo(1)
    expect(meanLuma(new Uint8ClampedArray([0, 0, 0, 255]))).toBe(0)
    expect(meanLuma(new Uint8ClampedArray([255, 0, 0, 0]))).toBeCloseTo(0.2126)
  })
})

describe('asyncChecks', () => {
  beforeEach(clearLumaCache)
  const one = (id: string) => book([page('c', 'cover'), page('p', 'content', [photo('e', id)])])

  test('dark photo is a warning, dim a note, normal nothing', async () => {
    const decode = decodeAt({ a: 0.15, b: 0.25, c: 0.5 })
    const w = await asyncChecks(one('a'), assets(), { copies: false, decode })
    expect(w).toMatchObject([{ check: 'dark', severity: 'warn', message: 'a.jpg may print very dark', pageId: 'p', elId: 'e', label: 'Page 2', key: 'dark:p:e' }])
    const n = await asyncChecks(one('b'), assets(), { copies: false, decode })
    expect(n).toMatchObject([{ check: 'dark', severity: 'note', message: 'b.jpg may print darker than on screen' }])
    expect(await asyncChecks(one('c'), assets(), { copies: false, decode })).toEqual([])
  })

  test('a null url is missing, with no dark issue', async () => {
    const decode = vi.fn(decodeAt({}))
    const out = await asyncChecks(one('a'), assets({ a: null }), { copies: false, decode })
    expect(out).toMatchObject([{ check: 'missing', severity: 'warn', message: 'a.jpg is missing and will print as a grey box' }])
    expect(decode).not.toHaveBeenCalled()
  })

  test('a decode that gives null is neither dark nor missing', async () => {
    expect(await asyncChecks(one('a'), assets(), { copies: false, decode: async () => null })).toEqual([])
  })

  test('one id on two pages: two issues, one load', async () => {
    const b = book([page('c', 'cover'), page('p', 'content', [photo('e', 'a')]), page('q', 'content', [photo('f', 'a')])])
    const a = assets()
    const out = await asyncChecks(b, a, { copies: false, decode: decodeAt({ a: 0.1 }) })
    expect(out.map((i) => i.key)).toEqual(['dark:p:e', 'dark:q:f'])
    expect(a.photoUrl).toHaveBeenCalledTimes(1)
  })

  test('user sticker: null is missing, a url is fine, an unknown id is missing', async () => {
    const b = book([page('c', 'cover'), page('p', 'content', [sticker('s1', 'user:u1'), sticker('s2', 'user:u2'), sticker('s3', 'user:zz'), sticker('s4', 'tw:1f3d4')])],
      { userStickers: [{ id: 'u1', relPath: 'stickers/u1.png' }, { id: 'u2', relPath: 'stickers/u2.png' }] })
    const a = assets({}, { u1: null })
    const out = await asyncChecks(b, a, { copies: false, decode: decodeAt({}) })
    expect(out.map((i) => [i.check, i.elId, i.message])).toEqual([
      ['missing', 's1', 'A sticker image is missing and will be left out'],
      ['missing', 's3', 'A sticker image is missing and will be left out'],
    ])
    expect(a.userStickerUrl.mock.calls).toEqual([['u1', 'stickers/u1.png'], ['u2', 'stickers/u2.png']])
  })

  test('Twemoji stickers are never looked up', async () => {
    const b = book([page('c', 'cover'), page('p', 'content', [sticker('s', 'tw:1f3d4')])])
    const a = assets()
    expect(await asyncChecks(b, a, { copies: false, decode: decodeAt({}) })).toEqual([])
    expect(a.userStickerUrl).not.toHaveBeenCalled()
  })

  test('progress counts each photo once', async () => {
    const b = book([page('c', 'cover'), page('p', 'content', [photo('e', 'a'), photo('f', 'b'), photo('g', 'c')])])
    const onProgress = vi.fn()
    await asyncChecks(b, assets(), { copies: false, decode: decodeAt({}), onProgress })
    expect(onProgress.mock.calls).toEqual([[1, 3], [2, 3], [3, 3]])
  })

  test('aborting after the first photo rejects and loads no more', async () => {
    const b = book([page('c', 'cover'), page('p', 'content', [photo('e', 'a'), photo('f', 'b'), photo('g', 'c')])])
    const a = assets()
    const ctl = new AbortController()
    await expect(asyncChecks(b, a, { copies: false, decode: decodeAt({}), signal: ctl.signal, onProgress: () => ctl.abort() }))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(a.photoUrl).toHaveBeenCalledTimes(1)
  })

  test('issues come in page then element order, photos and stickers mixed', async () => {
    const b = book([page('c', 'cover'), page('p', 'content', [sticker('s', 'user:u'), photo('e', 'a')])], { userStickers: [{ id: 'u', relPath: 'u.png' }] })
    const out = await asyncChecks(b, assets({ a: null }, { u: null }), { copies: false, decode: decodeAt({}) })
    expect(out.map((i) => i.elId)).toEqual(['s', 'e'])
  })

  test('copy covers: dark photo has no page and a stable key', async () => {
    const b = book([page('c', 'cover', [photo('hero', 'a', { role: 'cover-hero' })])], { crew: [{ id: 'm', name: 'Maya', coverPhotoId: 'b' }] })
    const out = await asyncChecks(b, assets(), { copies: true, decode: decodeAt({ b: 0.1 }) })
    expect(out).toMatchObject([{ check: 'dark', pageId: null, label: "Maya's cover", message: 'b.jpg may print very dark', key: 'dark:copy-m:cover-hero' }])
  })

  test('two runs decode each photo once, but still ask for the url each time', async () => {
    const b = book([page('c', 'cover'), page('p', 'content', [photo('e1', 'a'), photo('e2', 'b')])])
    const a = assets()
    const px: DecodePixels = async () => new Uint8ClampedArray([10, 10, 10, 255])
    const decode = vi.fn(px)
    const first = await asyncChecks(b, a, { copies: false, decode })
    const second = await asyncChecks(b, a, { copies: false, decode })
    expect(decode).toHaveBeenCalledTimes(2)
    expect(a.photoUrl).toHaveBeenCalledTimes(4)
    expect(second).toEqual(first)
  })

  test('a photo that goes missing after a cached run is still reported missing', async () => {
    const b = one('a')
    const decode = decodeAt({ a: 0.5 })
    await asyncChecks(b, assets(), { copies: false, decode })
    const r = await asyncChecks(b, assets({ a: null }), { copies: false, decode })
    expect(r.map((i) => i.check)).toEqual(['missing'])
  })
})
