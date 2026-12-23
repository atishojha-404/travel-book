// @vitest-environment happy-dom
// Draw mode: the Draw toggle, the Drawing bar and the pointer capture that turns a drag on a page into a doodle stroke.
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type DoodleEl, type Element, type Page } from '../../src/core/model'
import { doodleColours, strokeWidthMm } from '../../src/core/doodle'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { setBookInfo } from '../../src/core/crew'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(cleanup)

const SCALE = 2
const photo: Element = { id: 'ph', type: 'photo', box: { x: 10, y: 40, w: 60, h: 72 }, rotation: 0, photoId: 'x', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: '' } as Element
const pg = (id: string, elements: Element[] = []): Page => ({ id, kind: 'content', background: 'lined', elements })

function setup(extra: Element[] = []) {
  // spread 1 = p2 (left) | p3 (right)
  const book: Book = { ...newBook('T', 'A'), pages: [pg('p1'), pg('p2', [photo, ...extra]), pg('p3'), pg('p4')] }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <Editor assets={assets} scale={SCALE} stickers={[]} initialSpread={1} />
    </BookProvider>,
  )
  const drawButton = () => r.getByRole('button', { name: 'Draw' })
  const bar = () => r.queryByRole('toolbar', { name: 'Drawing' })
  const layer = (pageId: string) => r.container.querySelector(`[data-testid="draw-layer"][data-page-id="${pageId}"]`) as HTMLElement | null
  const doodles = (pageId: string) => api.book.pages.find((p) => p.id === pageId)!.elements.filter((e): e is DoodleEl => e.type === 'doodle')
  /** A drag in page mm on `pageId`'s layer (happy-dom's rects are at 0,0, so client px = mm × scale). */
  const drag = (pageId: string, pts: [number, number][], { id = 1, end = 'up' as 'up' | 'cancel' | 'none' } = {}) => {
    const el = layer(pageId)!
    const at = ([x, y]: [number, number]) => ({ clientX: x * SCALE, clientY: y * SCALE, pointerId: id, button: 0, pointerType: 'mouse' })
    fireEvent.pointerDown(el, at(pts[0]))
    for (const p of pts.slice(1)) fireEvent.pointerMove(el, at(p))
    const last = at(pts[pts.length - 1])
    if (end === 'up') fireEvent.pointerUp(el, last)
    else if (end === 'cancel') fireEvent.pointerCancel(el, last)
  }
  const undoSteps = () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n }
  return { ...r, api: () => api, drawButton, bar, layer, doodles, drag, undoSteps }
}

describe('Draw mode', () => {
  it('Draw toggles drawing and shows the Drawing bar; Done and Escape hide it', () => {
    const t = setup()
    expect(t.drawButton().getAttribute('aria-pressed')).toBe('false')
    expect(t.bar()).toBeNull()
    expect(t.layer('p2')).toBeNull()
    fireEvent.click(t.drawButton())
    expect(t.drawButton().getAttribute('aria-pressed')).toBe('true')
    const bar = t.bar()!
    expect(within(bar).getByRole('radiogroup', { name: 'Colour' })).toBeTruthy()
    expect(within(bar).getAllByRole('radio').map((r) => r.textContent)).toEqual([...doodleColours(t.api().book.theme).map((c) => c.name), 'Fine', 'Medium', 'Bold'])
    expect(within(bar).getByRole('radio', { name: 'Ink' }).getAttribute('aria-checked')).toBe('true')
    expect(within(bar).getByRole('radio', { name: 'Medium' }).getAttribute('aria-checked')).toBe('true')
    expect(t.layer('p2')).not.toBeNull()
    expect(t.layer('p3')).not.toBeNull()

    fireEvent.click(within(bar).getByRole('button', { name: 'Done' }))
    expect(t.bar()).toBeNull()
    expect(t.layer('p2')).toBeNull()

    fireEvent.click(t.drawButton())
    expect(t.bar()).not.toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(t.bar()).toBeNull()

    fireEvent.click(t.drawButton())
    fireEvent.click(t.drawButton())
    expect(t.bar()).toBeNull()
  })

  it('Escape typed in a text field does not end draw mode', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(t.bar()).not.toBeNull()
    input.remove()
  })

  it('drawing on a page with a photo neither selects nor moves the photo, and each stroke is one undo step', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    t.drag('p2', [[20, 50], [40, 60], [60, 55]]) // across the photo
    const p2 = t.api().book.pages[1]
    expect(p2.elements.find((e) => e.id === 'ph')).toEqual(photo)
    expect(t.container.querySelector('[data-testid="el"][data-selected="true"]')).toBeNull()
    expect(t.doodles('p2')).toHaveLength(1)
    expect(t.doodles('p2')[0].strokes).toHaveLength(1)
    expect(p2.elements.at(-1)!.type).toBe('doodle') // on top

    t.drag('p2', [[30, 100], [50, 120]])
    expect(t.doodles('p2')).toHaveLength(1)
    expect(t.doodles('p2')[0].strokes).toHaveLength(2)
    expect(t.undoSteps()).toBe(2)
    expect(t.doodles('p2')).toHaveLength(0)
  })

  it('outside draw mode a drag on the page adds nothing', () => {
    const t = setup()
    const page = t.container.querySelector('[data-page-id="p3"]') as HTMLElement
    fireEvent.pointerDown(page, { clientX: 20, clientY: 20, pointerId: 1, button: 0 })
    fireEvent.pointerMove(page, { clientX: 80, clientY: 80, pointerId: 1 })
    fireEvent.pointerUp(page, { clientX: 80, clientY: 80, pointerId: 1 })
    expect(t.doodles('p3')).toHaveLength(0)
    expect(t.api().canUndo).toBe(false)
  })

  it('pointer cancel adds nothing', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    t.drag('p3', [[20, 20], [40, 40]], { end: 'cancel' })
    expect(t.doodles('p3')).toHaveLength(0)
    expect(t.api().canUndo).toBe(false)
  })

  it('changing spread mid-stroke adds nothing and ends draw mode', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const el = t.layer('p3')!
    t.drag('p3', [[20, 20], [40, 40]], { end: 'none' })
    fireEvent.click(t.getByRole('button', { name: 'Next spread' }))
    fireEvent.pointerUp(el, { clientX: 80, clientY: 80, pointerId: 1 })
    expect(t.api().book.pages.every((p) => p.elements.every((e) => e.type !== 'doodle'))).toBe(true)
    expect(t.api().canUndo).toBe(false)
    expect(t.bar()).toBeNull()
  })

  it('Done mid-stroke adds nothing', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const el = t.layer('p3')!
    t.drag('p3', [[20, 20], [40, 40]], { end: 'none' })
    fireEvent.click(within(t.bar()!).getByRole('button', { name: 'Done' }))
    fireEvent.pointerUp(el, { clientX: 80, clientY: 80, pointerId: 1 })
    expect(t.doodles('p3')).toHaveLength(0)
    expect(t.api().canUndo).toBe(false)
  })

  it('while a pen draws, a palm on the screen is ignored', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const el = t.layer('p3')!
    const at = (x: number, y: number, id: number) => ({ clientX: x * SCALE, clientY: y * SCALE, pointerId: id, button: 0, pointerType: id === 1 ? 'pen' : 'touch' })
    fireEvent.pointerDown(el, at(20, 20, 1))
    fireEvent.pointerDown(el, at(100, 100, 2)) // the palm
    fireEvent.pointerMove(el, at(120, 120, 2))
    fireEvent.pointerMove(el, at(40, 20, 1))
    fireEvent.pointerUp(el, at(120, 120, 2))
    expect(t.doodles('p3')).toHaveLength(0) // the second finger's lift commits nothing
    fireEvent.pointerUp(el, at(40, 20, 1))
    const d = t.doodles('p3')
    expect(d).toHaveLength(1)
    expect(d[0].strokes).toHaveLength(1)
    // Only the first finger's line: the box stays near y = 20 mm and left of x = 100 mm.
    expect(d[0].box.y + d[0].box.h).toBeLessThan(30)
    expect(d[0].box.x + d[0].box.w).toBeLessThan(50)
  })
  it('a second finger drops the line being drawn; what is left of the two draws nothing', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const el = t.layer('p3')!
    const at = (x: number, y: number, id: number) => ({ clientX: x * SCALE, clientY: y * SCALE, pointerId: id, isPrimary: id === 1, button: 0, pointerType: 'touch' })
    fireEvent.pointerDown(el, at(20, 20, 1)); fireEvent.pointerMove(el, at(40, 20, 1))
    fireEvent.pointerDown(el, at(100, 100, 2))
    fireEvent.pointerUp(el, at(100, 100, 2))
    fireEvent.pointerMove(el, at(60, 60, 1)); fireEvent.pointerUp(el, at(60, 60, 1))
    expect(t.api().canUndo).toBe(false)
    fireEvent.pointerDown(el, at(20, 20, 1)); fireEvent.pointerMove(el, at(40, 20, 1)); fireEvent.pointerUp(el, at(40, 20, 1))
    expect(t.api().canUndo).toBe(true)
  })
  it('a pen takes over from the palm that came first', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const el = t.layer('p3')!
    const at = (x: number, y: number, id: number) => ({ clientX: x * SCALE, clientY: y * SCALE, pointerId: id, isPrimary: true, button: 0, pointerType: id === 1 ? 'pen' : 'touch' })
    fireEvent.pointerDown(el, at(150, 150, 2)); fireEvent.pointerMove(el, at(152, 150, 2))
    fireEvent.pointerDown(el, at(20, 20, 1)); fireEvent.pointerMove(el, at(40, 20, 1)); fireEvent.pointerMove(el, at(155, 150, 2))
    fireEvent.pointerUp(el, at(40, 20, 1)); fireEvent.pointerUp(el, at(155, 150, 2))
    const d = t.doodles('p3')
    expect(d).toHaveLength(1)
    expect(d[0].box.x + d[0].box.w).toBeLessThan(50) // the pen's line, not the palm's
    let n = 0
    while (t.api().canUndo) { act(() => t.api().undo()); n++ }
    expect(n).toBe(1)
  })

  it('a line dragged onto the other page stays on its own page, clamped to the trim', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const { w, h } = t.api().book.trim
    // From p2 (the left page) right across the gutter and down past the bottom edge.
    t.drag('p2', [[w - 20, h - 20], [w + 40, h + 30], [w + 80, h + 60]])
    expect(t.doodles('p3')).toHaveLength(0)
    const d = t.doodles('p2')
    expect(d).toHaveLength(1)
    const s = d[0].strokes[0]
    const mm = s.pts.map((v, i) => (i % 2 ? d[0].box.y + v * d[0].box.h : d[0].box.x + v * d[0].box.w))
    for (let i = 0; i < mm.length; i += 2) {
      expect(mm[i]).toBeLessThanOrEqual(w + 1e-3) // fractions are stored to 5 decimals
      expect(mm[i + 1]).toBeLessThanOrEqual(h + 1e-3)
    }
    expect(mm.at(-2)).toBeCloseTo(w, 3)
    expect(mm.at(-1)).toBeCloseTo(h, 3)
  })

  it('after undo removes the session doodle, the next stroke starts a new doodle', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    t.drag('p3', [[20, 20], [40, 40]])
    expect(t.doodles('p3')).toHaveLength(1)
    act(() => t.api().undo())
    expect(t.doodles('p3')).toHaveLength(0)
    t.drag('p3', [[60, 60], [80, 80]])
    expect(t.doodles('p3')).toHaveLength(1)
    expect(t.doodles('p3')[0].strokes).toHaveLength(1)
    t.drag('p3', [[60, 90], [80, 100]])
    expect(t.doodles('p3')).toHaveLength(1)
    expect(t.doodles('p3')[0].strokes).toHaveLength(2)
  })

  it('a stroke on each page makes one doodle per page', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    t.drag('p2', [[20, 20], [40, 40]])
    t.drag('p3', [[20, 20], [40, 40]])
    expect(t.doodles('p2')).toHaveLength(1)
    expect(t.doodles('p3')).toHaveLength(1)
  })

  it('the colour and width chosen are used', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const bar = t.bar()!
    fireEvent.click(within(bar).getByRole('radio', { name: 'Red' }))
    fireEvent.click(within(bar).getByRole('radio', { name: 'Bold' }))
    expect(within(bar).getByRole('radio', { name: 'Red' }).getAttribute('aria-checked')).toBe('true')
    t.drag('p3', [[20, 20], [60, 30], [90, 80]])
    const d = t.doodles('p3')[0]
    expect(d.strokes[0].color).toBe('#c0392b')
    expect(strokeWidthMm(d, d.strokes[0])).toBeCloseTo(2.4, 3)
    // The choice outlasts leaving and re-entering draw mode.
    fireEvent.click(within(t.bar()!).getByRole('button', { name: 'Done' }))
    fireEvent.click(t.drawButton())
    expect(within(t.bar()!).getByRole('radio', { name: 'Red' }).getAttribute('aria-checked')).toBe('true')
    expect(within(t.bar()!).getByRole('radio', { name: 'Bold' }).getAttribute('aria-checked')).toBe('true')
  })

  it('a tap draws a dot', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    t.drag('p3', [[50, 50]])
    const d = t.doodles('p3')
    expect(d).toHaveLength(1)
    expect(d[0].strokes[0].pts).toHaveLength(2)
  })

  it('non-finite pointer coordinates are dropped', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const el = t.layer('p3')!
    fireEvent.pointerDown(el, { clientX: 40, clientY: 40, pointerId: 1, button: 0 })
    fireEvent.pointerMove(el, { clientX: NaN, clientY: 40, pointerId: 1 })
    fireEvent.pointerMove(el, { clientX: 80, clientY: 60, pointerId: 1 })
    fireEvent.pointerUp(el, { clientX: 80, clientY: 60, pointerId: 1 })
    const s = t.doodles('p3')[0].strokes[0]
    expect(s.pts.every(Number.isFinite)).toBe(true)
  })

  it('turning Draw on clears the selection', () => {
    const t = setup()
    const ph = t.container.querySelector('[data-testid="el"][data-id="ph"]') as HTMLElement
    fireEvent.pointerDown(ph, { clientX: 40, clientY: 100, pointerId: 1, button: 0 })
    fireEvent.pointerUp(ph, { clientX: 40, clientY: 100, pointerId: 1 })
    expect(t.container.querySelector('[data-testid="el"][data-selected="true"]')).not.toBeNull()
    fireEvent.click(t.drawButton())
    expect(t.container.querySelector('[data-testid="el"][data-selected="true"]')).toBeNull()
  })

  it('using Add stamp ends draw mode', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    fireEvent.click(t.getByRole('button', { name: 'Add stamp' }))
    expect(t.bar()).toBeNull()
    expect(t.drawButton().getAttribute('aria-pressed')).toBe('false')
    expect(t.api().book.pages.some((p) => p.elements.some((e) => e.type === 'stamp'))).toBe(true)
  })

  it('in draw mode an element hanging past the page edge can be neither selected nor moved', () => {
    // Half of it lies left of p2's trim, where there is no draw layer to cover it.
    const hang: Element = { ...photo, id: 'hang', box: { x: -20, y: 150, w: 40, h: 30 } } as Element
    const t = setup([hang])
    fireEvent.click(t.drawButton())
    const box = t.container.querySelector('[data-testid="el"][data-id="hang"]') as HTMLElement
    expect(box.style.pointerEvents).toBe('none')
    fireEvent.pointerDown(box, { clientX: -10 * SCALE, clientY: 160 * SCALE, pointerId: 1, button: 0, pointerType: 'mouse' })
    fireEvent.pointerMove(box, { clientX: 30 * SCALE, clientY: 190 * SCALE, pointerId: 1, pointerType: 'mouse' })
    fireEvent.pointerUp(box, { clientX: 30 * SCALE, clientY: 190 * SCALE, pointerId: 1, pointerType: 'mouse' })
    expect(t.container.querySelector('[data-testid="el"][data-selected="true"]')).toBeNull()
    expect(t.api().book.pages[1].elements.find((e) => e.id === 'hang')!.box).toEqual(hang.box)
    expect(t.api().canUndo).toBe(false)
    // Out of draw mode it is an ordinary element again.
    fireEvent.click(t.drawButton())
    expect(box.style.pointerEvents).toBe('')
  })

  it('Done, or Escape from inside the Drawing bar, puts focus back on Draw', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const done = within(t.bar()!).getByRole('button', { name: 'Done' })
    done.focus()
    fireEvent.click(done)
    expect(t.bar()).toBeNull()
    expect(document.activeElement).toBe(t.drawButton())

    fireEvent.click(t.drawButton())
    const swatch = within(t.bar()!).getByRole('radio', { name: 'Ink' })
    swatch.focus()
    fireEvent.keyDown(swatch, { key: 'Escape' })
    expect(t.bar()).toBeNull()
    expect(document.activeElement).toBe(t.drawButton())
  })

  it('a stroke ending before the editor re-renders keeps an edit made just before it', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    act(() => {
      t.api().apply(setBookInfo({ title: 'Renamed' }))
      t.drag('p3', [[20, 20], [40, 40]]) // the layer still holds the onStroke of the last render
    })
    expect(t.api().book.title).toBe('Renamed')
    expect(t.doodles('p3')).toHaveLength(1)
    expect(t.undoSteps()).toBe(2)
  })

  it('a pointer released off the layer without capture does not leave the page ignoring presses', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const el = t.layer('p3')!
    el.setPointerCapture = () => { throw new Error('no capture') }
    fireEvent.pointerDown(el, { clientX: 40, clientY: 40, pointerId: 1, button: 0, pointerType: 'mouse' })
    fireEvent.pointerMove(el, { clientX: 80, clientY: 60, pointerId: 1, pointerType: 'mouse' })
    fireEvent.pointerUp(window, { clientX: 900, clientY: 60, pointerId: 1, pointerType: 'mouse' }) // released outside
    expect(t.doodles('p3')[0]?.strokes).toHaveLength(1) // the line drawn so far is kept, as with capture
    t.drag('p3', [[60, 90], [80, 100]], { id: 2 })
    expect(t.doodles('p3')[0].strokes).toHaveLength(2)
  })

  it('a pen barrel or eraser button does not draw', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const el = t.layer('p3')!
    for (const button of [5, 2]) {
      fireEvent.pointerDown(el, { clientX: 40, clientY: 40, pointerId: 1, button, pointerType: 'pen' })
      fireEvent.pointerMove(el, { clientX: 80, clientY: 60, pointerId: 1, pointerType: 'pen' })
      fireEvent.pointerUp(el, { clientX: 80, clientY: 60, pointerId: 1, button, pointerType: 'pen' })
    }
    expect(t.doodles('p3')).toHaveLength(0)
    t.drag('p3', [[20, 20], [40, 40]], { id: 3 }) // the pen tip (button 0) draws
    expect(t.doodles('p3')).toHaveLength(1)
  })

  it('reads the layer position on every move, so scrolling mid-stroke does not shift the line', () => {
    const t = setup()
    fireEvent.click(t.drawButton())
    const el = t.layer('p3')!
    let left = 0
    el.getBoundingClientRect = () => ({ left, top: 0, right: left + 300, bottom: 400, width: 300, height: 400, x: left, y: 0, toJSON() {} }) as DOMRect
    fireEvent.pointerDown(el, { clientX: 20 * SCALE, clientY: 20 * SCALE, pointerId: 1, button: 0, pointerType: 'mouse' })
    left = 10 * SCALE // the stage scrolled the page 10 mm right under the pointer
    fireEvent.pointerMove(el, { clientX: 50 * SCALE, clientY: 40 * SCALE, pointerId: 1, pointerType: 'mouse' })
    fireEvent.pointerUp(el, { clientX: 50 * SCALE, clientY: 40 * SCALE, pointerId: 1, pointerType: 'mouse' })
    const d = t.doodles('p3')[0]
    const s = d.strokes[0]
    expect(d.box.x + s.pts.at(-2)! * d.box.w).toBeCloseTo(40, 2)
    expect(d.box.x + s.pts[0] * d.box.w).toBeCloseTo(20, 2)
  })

  describe('recolour', () => {
    const select = (t: ReturnType<typeof setup>, id: string) => {
      const el = t.container.querySelector(`[data-testid="el"][data-id="${id}"]`) as HTMLElement
      fireEvent.pointerDown(el, { clientX: 40, clientY: 40, pointerId: 1, button: 0 })
      fireEvent.pointerUp(el, { clientX: 40, clientY: 40, pointerId: 1 })
    }
    const drawn = () => {
      const t = setup()
      fireEvent.click(t.drawButton())
      t.drag('p3', [[20, 20], [60, 20], [60, 60]])
      t.drag('p3', [[20, 80], [60, 90]])
      fireEvent.click(within(t.bar()!).getByRole('button', { name: 'Done' }))
      const d = t.doodles('p3')[0]
      select(t, d.id)
      const inspector = t.getByRole('complementary', { name: 'Inspector' })
      return { t, d, inspector, group: () => within(inspector).getByRole('radiogroup', { name: 'Colour' }) }
    }

    it('shows a Colour group; picking Red recolours every stroke in one undo step', () => {
      const { t, d, group } = drawn()
      expect(d.strokes.length).toBe(2)
      expect(within(group()).getByRole('radio', { name: 'Ink' }).getAttribute('aria-checked')).toBe('true')
      fireEvent.click(within(group()).getByRole('radio', { name: 'Red' }))
      expect(t.doodles('p3')[0].strokes.map((s) => s.color)).toEqual(['#c0392b', '#c0392b'])
      expect(within(group()).getByRole('radio', { name: 'Red' }).getAttribute('aria-checked')).toBe('true')
      act(() => t.api().undo())
      expect(t.doodles('p3')[0].strokes.map((s) => s.color)).toEqual(d.strokes.map((s) => s.color))
    })

    it('shows no current colour when the strokes differ', () => {
      const { t, d, group } = drawn()
      act(() => t.api().apply((b) => ({
        ...b, pages: b.pages.map((p) => p.id !== 'p3' ? p : { ...p, elements: p.elements.map((e) => e.id !== d.id || e.type !== 'doodle' ? e : { ...e, strokes: e.strokes.map((s, i) => i ? { ...s, color: '#c0392b' } : s) }) }),
      })))
      expect(within(group()).getAllByRole('radio').some((r) => r.getAttribute('aria-checked') === 'true')).toBe(false)
    })
  })
})
