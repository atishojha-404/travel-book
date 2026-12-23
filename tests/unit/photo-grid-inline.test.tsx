// @vitest-environment happy-dom
// The photo grid in a page that scrolls (Pick on a phone). Not in StrictMode, whose second run of effects hides what a build does.
import { useRef } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PhotoGrid } from '../../src/ui/PhotoGrid'

const at = { screen: 600, starts: 400 }
beforeEach(() => {
  Object.assign(at, { screen: 600, starts: 400 })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('page')) return at.screen
    return this.classList.contains('tb-grid') ? parseFloat((this.firstElementChild as HTMLElement).style.height) : 0
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
  // The page starts 300 down the window, under the header and what is said there.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, this.classList.contains('page') ? 300 : this.classList.contains('tb-grid') ? 300 + at.starts : 0, 300, 0)
  })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

/** Three to a row, rows 100 high. */
function Page({ photos }: { photos: number }) {
  const page = useRef<HTMLDivElement>(null)
  const items = Array.from({ length: photos }, (_, i) => String(i))
  return <div ref={page} className="page"><PhotoGrid sections={[{ key: 'a', items }]} itemKey={(i) => i} renderItem={(i) => <i data-testid="photo">{i}</i>} columns={3} cellW={100} cellH={100} gap={0} scrollWith={page} /></div>
}
const frame = () => act(async () => { await new Promise((r) => setTimeout(r, 40)) })

it('draws what is in reach of the screen, not every photo of a long trip', async () => {
  const { getAllByTestId } = render(<Page photos={3000} />); await frame()
  // 200 px of it on the screen, and three rows more.
  expect(getAllByTestId('photo').length).toBeGreaterThanOrEqual(15)
  expect(getAllByTestId('photo').length).toBeLessThan(30)
})
it('draws all of a short one that is in reach', async () => {
  at.starts = 550
  const { getAllByTestId } = render(<Page photos={9} />); await frame()
  expect(getAllByTestId('photo')).toHaveLength(9)
})
it('follows when what is above it gets smaller', async () => {
  at.starts = 1200
  const { getAllByTestId, queryAllByTestId, rerender } = render(<Page photos={30} />); await frame()
  expect(queryAllByTestId('photo').length).toBeLessThan(3)
  at.starts = 100
  rerender(<Page photos={30} />); await frame()
  expect(getAllByTestId('photo').length).toBeGreaterThanOrEqual(24)
})
