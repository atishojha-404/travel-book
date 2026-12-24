// @vitest-environment happy-dom
// The pictures of the photo being looked at and the next ones: there at once, sharper when ready, and let go.
import { act, cleanup, render } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AssetContext, type AssetSource } from '../../src/ui/assets'
import { sharpEdge, usePictures } from '../../src/ui/pictures'

const live = new Set<string>()
beforeEach(() => {
  live.clear()
  let n = 0
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => { const u = `blob:${++n}`; live.add(u); return u })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => { live.delete(u) })
  vi.stubGlobal('Image', class { onload?: () => void; onerror?: () => void; naturalWidth = 400; naturalHeight = 300; set src(s: string) { queueMicrotask(() => (s.includes('broken') ? this.onerror?.() : this.onload?.())) } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

function setup(bigPhoto?: AssetSource['bigPhoto']) {
  const assets: AssetSource = { photoUrl: async (id) => (id === 'gone' ? null : `data:${id}`), userStickerUrl: async () => null, saveUserSticker: async () => ({ id: '', relPath: '' }), bigPhoto }
  let got!: ReturnType<typeof usePictures>
  function Probe({ small, big, edge }: { small: string[]; big: string[]; edge: number }) { got = usePictures(small, big, edge); return null }
  const view = (small: string[], big: string[], edge = 1024) => <StrictMode><AssetContext.Provider value={assets}><Probe small={small} big={big} edge={edge} /></AssetContext.Provider></StrictMode>
  const r = render(view([], []))
  return { got: (id: string) => got(id), show: async (small: string[], big: string[], edge?: number) => { await act(async () => { r.rerender(view(small, big, edge)); await new Promise((ok) => setTimeout(ok, 5)) }) }, unmount: r.unmount }
}

describe('pictures of the photos gone through', () => {
  it('has the small one with its shape, says which can\'t be read, and is still finding out about others', async () => {
    const s = setup()
    expect(s.got('a')).toBeUndefined()
    await s.show(['a', 'gone', 'broken'], [])
    expect(s.got('a')).toEqual({ url: 'data:a', ratio: 4 / 3 })
    expect(s.got('gone')).toBeNull()
    expect(s.got('broken')).toBeNull()
  })
  it('makes the sharper ones one at a time, the one on screen first, and keeps only those wanted', async () => {
    let active = 0, peak = 0
    const asked: string[] = []
    const s = setup(async (id, edge) => { asked.push(`${id} ${edge}`); peak = Math.max(peak, ++active); await new Promise((r) => setTimeout(r, 1)); active--; return new Blob([id]) })
    await s.show(['a', 'b', 'c'], ['a', 'b', 'c'])
    await vi.waitFor(() => expect(live.size).toBe(3))
    expect(asked).toEqual(['a 1024', 'b 1024', 'c 1024']); expect(peak).toBe(1)
    expect(s.got('a')?.sharp).toMatch(/^blob:/)
    await s.show(['b', 'c', 'd'], ['b', 'c', 'd'])
    await vi.waitFor(() => expect(asked).toHaveLength(4))
    await vi.waitFor(() => expect(live.size).toBe(3))
    expect(s.got('a')).toBeUndefined()
    s.unmount()
    expect(live.size).toBe(0)
  })
  it('drops one that comes too late, and goes to the photo on screen by then', async () => {
    const waiting: (() => void)[] = [], asked: string[] = []
    const s = setup((id) => { asked.push(id); return new Promise((ok) => waiting.push(() => ok(new Blob([id])))) })
    await s.show(['a', 'b'], ['a', 'b'])
    await s.show(['x', 'y'], ['x', 'y'])
    expect(asked).toEqual(['a'])
    await act(async () => { waiting[0](); await new Promise((r) => setTimeout(r, 5)) })
    expect(live.size).toBe(0)
    expect(asked).toEqual(['a', 'x'])
  })
  it('one that can\'t be made is not tried again and again, and a larger screen gets a larger one', async () => {
    const asked: string[] = []
    const s = setup(async (id, edge) => { asked.push(`${id} ${edge}`); return id === 'a' ? null : new Blob([id]) })
    await s.show(['a', 'b'], ['a', 'b']); await s.show(['a', 'b'], ['a', 'b'])
    expect(asked).toEqual(['a 1024', 'b 1024'])
    await s.show(['a', 'b'], ['a', 'b'], 1536)
    expect(asked).toEqual(['a 1024', 'b 1024', 'b 1536'])
    expect(live.size).toBe(1)
    await s.show(['a', 'b'], ['a', 'b'], 1024)
    expect(asked).toHaveLength(3)
  })
  it('is as large as the screen shows, in steps, and never huge', () => {
    expect(sharpEdge(366, 500, 3)).toBe(1536)
    expect(sharpEdge(300, 200, 1)).toBe(0) // the small one does
    expect(sharpEdge(1400, 700, 1)).toBe(1536)
    expect(sharpEdge(1400, 1000, 3)).toBe(2560)
  })
})
