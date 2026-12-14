// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { newBook, type Book, type DoodleEl } from '../../src/core/model'
import { strokePath, strokeWidthMm } from '../../src/core/doodle'
import { PageView } from '../../src/ui/render/PageView'

afterEach(cleanup)

const doodle = (w: number, h: number): DoodleEl => ({
  id: 'd1', type: 'doodle', rotation: 0, box: { x: 10, y: 20, w, h },
  strokes: [
    { color: '#c0392b', width: 0.02, pts: [0, 0, 0.5, 0.8, 1, 0.2] },
    { color: '#2f6fd6', width: 0.05, pts: [0.5, 0.5] },
  ],
})
const show = (el: DoodleEl) => {
  const book: Book = { ...newBook('T', 'A'), pages: [{ id: 'p1', kind: 'content', background: 'lined', elements: [el] }] }
  return render(<PageView page={book.pages[0]} book={book} scale={2} />)
}

describe('DoodleView', () => {
  it('draws one round stroked path per stroke in box mm', () => {
    const el = doodle(40, 30)
    const { container } = show(el)
    const svg = container.querySelector('[data-type="doodle"] svg')!
    expect(svg.getAttribute('viewBox')).toBe('0 0 40 30')
    const paths = Array.from(svg.querySelectorAll('path'))
    expect(paths).toHaveLength(2)
    paths.forEach((p, i) => {
      const s = el.strokes[i]
      expect(p.getAttribute('fill')).toBe('none')
      expect(p.getAttribute('stroke')).toBe(s.color)
      expect(Number(p.getAttribute('stroke-width'))).toBeCloseTo(strokeWidthMm(el, s))
      expect(p.getAttribute('stroke-linecap')).toBe('round')
      expect(p.getAttribute('stroke-linejoin')).toBe('round')
      expect(p.getAttribute('d')).toBe(strokePath(s.pts, 40, 30))
    })
  })

  it('resizing keeps proportion: double the box, double the line width and the path', () => {
    const a = show(doodle(40, 30)).container.querySelector('[data-type="doodle"] path')!
    const wa = Number(a.getAttribute('stroke-width')), da = a.getAttribute('d')!
    cleanup()
    const b = show(doodle(80, 60)).container.querySelector('[data-type="doodle"] path')!
    expect(Number(b.getAttribute('stroke-width'))).toBeCloseTo(2 * wa)
    expect(b.getAttribute('d')).toBe(strokePath(doodle(40, 30).strokes[0].pts, 80, 60))
    expect(da).not.toBe(b.getAttribute('d'))
  })
})
