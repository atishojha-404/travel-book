// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Book, Element } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { PageView } from '../../src/ui/render/PageView'
import { trimClipPath } from '../../src/ui/render/common'

afterEach(cleanup)

const trim = { w: 203.2, h: 203.2 }
const points = (s: string) => [...s.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => [parseFloat(m[1]), parseFloat(m[2])])

describe('trimClipPath', () => {
  it('is undefined for a box inside the trim', () => {
    expect(trimClipPath({ x: 10, y: 10, w: 50, h: 40 }, 0, trim, 2)).toBeUndefined()
  })
  it('is undefined for a rotated box whose bounds stay inside the trim', () => {
    expect(trimClipPath({ x: 50, y: 50, w: 40, h: 40 }, 45, trim, 2)).toBeUndefined()
  })
  it('maps the trim into an unrotated box that bleeds past it', () => {
    const p = trimClipPath({ x: -3, y: -3, w: 216, h: 303 }, 0, { w: 210, h: 297 }, 1)!
    expect(p.startsWith('polygon(')).toBe(true)
    expect(points(p)).toEqual([[3, 3], [213, 3], [213, 300], [3, 300]])
  })
  it('scales to px', () => {
    const p = trimClipPath({ x: -3, y: -3, w: 216, h: 303 }, 0, { w: 210, h: 297 }, 2)!
    expect(points(p)).toEqual([[6, 6], [426, 6], [426, 600], [6, 600]])
  })
  it('rotates the trim by minus the box rotation about the box centre', () => {
    const box = { x: -20, y: 10, w: 100, h: 60 }
    const p = points(trimClipPath(box, 90, { w: 200, h: 100 }, 1)!)
    const c = [box.x + box.w / 2, box.y + box.h / 2]
    const corners = [[0, 0], [200, 0], [200, 100], [0, 100]]
    // R(-90): (x, y) -> (y, -x)
    const want = corners.map(([x, y]) => [(y - c[1]) + box.w / 2, -(x - c[0]) + box.h / 2])
    expect(p).toHaveLength(4)
    p.forEach(([x, y], i) => { expect(x).toBeCloseTo(want[i][0], 2); expect(y).toBeCloseTo(want[i][1], 2) })
  })
})

describe('PageView clipping', () => {
  const photo = (id: string, box: Element['box'], rotation = 0): Element =>
    ({ id, type: 'photo', box, rotation, photoId: 'x', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' })
  const book = (els: Element[]): Book => ({ ...newBook('T', 'A'), pages: [{ id: 'p', kind: 'content', background: 'lined', elements: els }] })

  it('clips the content wrapper of an element past the trim, never the element box', () => {
    const b = book([photo('edge', { x: -3, y: -3, w: 209.2, h: 209.2 }), photo('in', { x: 10, y: 10, w: 40, h: 40 })])
    const { container } = render(<PageView page={b.pages[0]} book={b} scale={2} showGuides />)
    const els = Array.from(container.querySelectorAll<HTMLElement>('[data-testid="el"]'))
    expect(els).toHaveLength(2)
    for (const el of els) { expect(el.style.clipPath).toBe(''); expect(el.style.overflow).not.toBe('hidden') }
    const wrap = (el: HTMLElement) => el.firstElementChild as HTMLElement
    expect(wrap(els[0]).style.clipPath).toContain('polygon(')
    expect(wrap(els[0]).style.position).toBe('absolute')
    expect(wrap(els[1]).style.clipPath).toBe('')
    const page = container.querySelector('[data-testid="page"]') as HTMLElement
    expect(page.style.overflow).not.toBe('hidden')
  })
})
