// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Element, type Page, type PageKind } from '../../src/core/model'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())
const PHONE: Arrangement = { size: 'small', sideways: false }, SIDEWAYS: Arrangement = { size: 'small', sideways: true }, LAPTOP: Arrangement = { size: 'wide', sideways: true }
const tape: Element = { id: 't', type: 'tape', box: { x: 10, y: 20, w: 30, h: 10 }, rotation: 0, color: '#f4d03f' }
const pg = (id: string, kind: PageKind, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements })

function setup(at = PHONE) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async () => null as never, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const book = { ...newBook('T', 'A'), pages: [pg('p1', 'cover'), pg('p2', 'content', [tape]), pg('p3', 'content'), pg('p4', 'back')] }
  const view = (a: Arrangement) => (
    <ArrangementContext.Provider value={a}>
      <BookProvider initial={book} folderKey="k" save={async () => {}}><Probe /><Editor assets={assets} scale={2} stickers={[]} initialSpread={1} initialPage={1} /></BookProvider>
    </ArrangementContext.Provider>)
  const r = render(view(at))
  return { api: () => api, book, turn: (a: Arrangement) => r.rerender(view(a)) }
}
const zoomBar = () => screen.getByRole('group', { name: 'Zoom' })
const press = (name: string) => fireEvent.click(within(zoomBar()).getByRole('button', { name }))
const names = () => within(zoomBar()).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)
/** How large the page is, against the fitted one. */
const zoom = () => Math.round((parseFloat(screen.getAllByTestId('page')[0].style.width) / (2 * 203.2)) * 100)

describe('the zoom buttons', () => {
  it('step from Fit to four times and back', () => {
    const w = setup()
    expect(names()).toEqual(['Zoom in'])
    const seen = [zoom()]
    for (let i = 0; i < 4; i++) { press('Zoom in'); seen.push(zoom()) }
    expect(seen).toEqual([100, 150, 225, 338, 400])
    expect((within(zoomBar()).getByRole('button', { name: 'Zoom in' }) as HTMLButtonElement).disabled).toBe(true)
    expect(zoomBar().textContent).toContain('Zoom 400%')
    press('Zoom out'); expect(zoom()).toBe(338)
    press('Fit'); expect(zoom()).toBe(100)
    expect(names()).toEqual(['Zoom in'])
    expect(w.api().book).toBe(w.book)
  })
  it('another page, the way the device is held, and one or both pages go back to Fit', () => {
    const w = setup()
    press('Zoom in'); fireEvent.click(screen.getByRole('button', { name: 'Next page' })); expect(zoom()).toBe(100)
    press('Zoom in'); w.turn(SIDEWAYS); expect(zoom()).toBe(100)
    w.turn(PHONE); press('Zoom in')
    fireEvent.click(screen.getByRole('button', { name: 'More' })); fireEvent.click(screen.getByRole('checkbox', { name: 'Both pages' }))
    expect(zoom()).toBe(100)
  })
  it('adding, selecting and undoing keep it', () => {
    const w = setup()
    press('Zoom in')
    fireEvent.click(screen.getByRole('button', { name: 'Add' })); fireEvent.click(screen.getByRole('button', { name: 'Text' }))
    expect(zoom()).toBe(150)
    act(() => w.api().undo())
    expect(zoom()).toBe(150)
  })
  it('are not there on a laptop', () => {
    setup(LAPTOP)
    expect(screen.queryByRole('group', { name: 'Zoom' })).toBeNull()
  })
})
