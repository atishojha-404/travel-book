// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { encodePlaces, parsePlaces, type PlaceIndex } from '../../src/core/places'
import type { Features } from '../../src/core/score'
import type { AssetSource } from '../../src/ui/assets'
import { BookProvider, useBook } from '../../src/ui/useBook'
import { Workspace } from '../../src/ui/Workspace'

const load = vi.hoisted(() => ({ fn: vi.fn<() => Promise<unknown>>() }))
vi.mock('../../src/platform/places', () => ({ loadPlaces: () => load.fn() }))

beforeEach(() => { vi.stubGlobal('fetch', async () => new Response('[]')) })
afterEach(() => { cleanup(); vi.useRealTimers(); load.fn.mockReset() })

const index = parsePlaces(encodePlaces([{ name: 'Lukla', lat: 27.6869, lon: 86.7314 }]))
const items: MediaItem[] = Array.from({ length: 4 }, (_, i) => ({
  id: `p${i}.jpg`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-05T0${6 + i}:00:00`,
  camera: 'c', orientation: 1, width: 400, height: 300, gps: [27.688, 86.732] as [number, number],
}))
const features = new Map<string, Features>(items.map((it, i) => [it.id, {
  sharpness: 2000, meanLuma: 128, clipped: 0, isScreenshot: false, dhash: BigInt.asUintN(64, BigInt(i + 1) * 0x9e3779b97f4a7c15n).toString(16).padStart(16, '0'),
}]))
const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }

const unbuilt = (): Book => ({ ...newBook('Trek', 'A'), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: items.map((i) => i.id) })

function setup(book: Book = unbuilt()) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(
    <BookProvider initial={book} folderKey="k" save={async () => {}} savedProject={book}>
      <Probe />
      <Workspace assets={assets} items={items} videos={[]} features={features} phase="done" autoPick={false} onChangeFolder={() => {}} status={null} />
    </BookProvider>,
  )
  return () => api
}

describe('Workspace place names', () => {
  it('names the photos on open without an undo step or an unsaved book', async () => {
    load.fn.mockResolvedValue(index)
    const api = setup()
    await act(async () => {})
    expect(api().book.photos.every((p) => p.place === 'Lukla')).toBe(true)
    expect(api().canUndo).toBe(false)
    expect(api().projectState).toBe('saved')
  })

  it('does not load the place list when no photo has GPS to name', async () => {
    load.fn.mockResolvedValue(index)
    const book: Book = { ...newBook('Trek', 'A'), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt, place: 'Home' })), picks: [] }
    render(
      <BookProvider initial={book} folderKey="k" save={async () => {}}>
        <Workspace assets={assets} items={items} videos={[]} features={features} phase="done" autoPick={false} onChangeFolder={() => {}} status={null} />
      </BookProvider>,
    )
    await act(async () => {})
    expect(load.fn).not.toHaveBeenCalled()
  })

  it('Build waits for the place names, then lays out', async () => {
    let resolve!: (v: PlaceIndex) => void
    load.fn.mockReturnValue(new Promise((r) => { resolve = r }))
    const api = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
    expect(screen.getByText('Finding place names…')).toBeTruthy()
    expect(api().book.pages).toHaveLength(0)
    await act(async () => { resolve(index) })
    expect(api().book.pages.length).toBeGreaterThan(0)
    expect(api().book.photos[0].place).toBe('Lukla')
    expect(screen.queryByText('Finding place names…')).toBeNull()
  })

  it('a page size change on a built book waits for the place names too', async () => {
    let resolve!: (v: PlaceIndex) => void
    load.fn.mockReturnValue(new Promise((r) => { resolve = r }))
    const api = setup(autoLayout(unbuilt(), items))
    fireEvent.click(screen.getByRole('button', { name: 'Pick' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Page size' }), { target: { value: 'A4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change size and replace my layout' }))
    expect(screen.getByText('Finding place names…')).toBeTruthy()
    expect(api().book.trim.preset).toBe('8in')
    await act(async () => { resolve(index) })
    expect(api().book.trim.preset).toBe('A4')
    expect(api().book.photos[0].place).toBe('Lukla')
  })

  it('Build gives up waiting after 5 seconds', async () => {
    vi.useFakeTimers()
    load.fn.mockReturnValue(new Promise(() => {}))
    const api = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
    expect(screen.getByText('Finding place names…')).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(4900) })
    expect(api().book.pages).toHaveLength(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(200) })
    expect(api().book.pages.length).toBeGreaterThan(0)
  })
})
