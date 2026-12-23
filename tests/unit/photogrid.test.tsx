// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PhotoGrid } from '../../src/ui/PhotoGrid'

afterEach(() => cleanup())

const ids = (n: number) => Array.from({ length: n }, (_, i) => `i${i}`)
const grid = (n: number) => (
  <PhotoGrid sections={[{ key: 's', header: <h3>Head</h3>, items: ids(n) }]} itemKey={(x) => x} renderItem={(x) => <span data-k={x}>{x}</span>} />
)
const shown = (c: HTMLElement) => Array.from(c.querySelectorAll('[data-k]')).map((e) => (e as HTMLElement).dataset.k!)
const scrollTo = async (el: HTMLElement, top: number) => {
  Object.defineProperty(el, 'scrollTop', { value: top, configurable: true })
  fireEvent.scroll(el)
  await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))) })
}

describe('PhotoGrid', () => {
  it('renders only the rows near the viewport and follows the scroll position', async () => {
    const { container } = render(grid(1000))
    const before = shown(container)
    expect(before[0]).toBe('i0')
    expect(before.length).toBeLessThan(100)
    await scrollTo(container.querySelector('[data-testid="photo-grid"]') as HTMLElement, 10_000)
    const after = shown(container)
    expect(after.length).toBeGreaterThan(0)
    expect(after.length).toBeLessThan(100)
    expect(after).not.toContain('i0')
    expect(Number(after[0].slice(1))).toBeGreaterThan(100)
  })

  it('shows rows again when the content shrinks below a stale scroll position', async () => {
    const { container, rerender } = render(grid(1000))
    await scrollTo(container.querySelector('[data-testid="photo-grid"]') as HTMLElement, 20_000)
    rerender(grid(10))
    expect(shown(container)).toContain('i0')
  })

  it('fits a given number of columns to its width, keeping the shape of the tiles', () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { get: () => 366, configurable: true })
    try {
      const cols = { current: 0 }
      const { container } = render(<PhotoGrid columns={3} colsRef={cols} sections={[{ key: 's', items: ids(7) }]} itemKey={(x) => x} renderItem={(x) => <span data-k={x}>{x}</span>} />)
      const tiles = Array.from(container.querySelectorAll<HTMLElement>('[data-k]')).map((e) => e.parentElement!)
      expect(tiles[0].style.width).toBe('118px')
      expect(parseFloat(tiles[0].style.height)).toBeCloseTo((118 * 120) / 132, 1)
      expect(tiles[0].parentElement!.children).toHaveLength(3)
      expect(cols.current).toBe(3)
    } finally { Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth') }
  })

  it('scrolls with what it is in, rendering only the rows in view there', async () => {
    const outer = { current: null as HTMLDivElement | null }
    function Page() { return <div ref={outer} data-testid="outer"><PhotoGrid scrollWith={outer} sections={[{ key: 's', items: ids(1000) }]} itemKey={(x) => x} renderItem={(x) => <span data-k={x}>{x}</span>} /></div> }
    const { container } = render(<Page />)
    expect(shown(container)).toContain('i0')
    expect(shown(container).length).toBeLessThan(100)
    // happy-dom lays nothing out: scrolled down, the grid is that much further up.
    const page = outer.current!, grid = container.querySelector('[data-testid="photo-grid"]') as HTMLElement
    grid.getBoundingClientRect = () => new DOMRect(0, -page.scrollTop, 300, 0)
    await scrollTo(page, 10_000)
    expect(shown(container)).not.toContain('i0')
    expect(shown(container).length).toBeGreaterThan(0)
  })
})
