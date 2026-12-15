// @vitest-environment happy-dom
// The Inspector's Layout panel: a group of plain buttons (not radios) that rearranges the page's photos.
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Book, Element, Page, PageKind } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { makePanorama } from '../../src/core/layout/panorama'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: vi.fn() }
const pg = (id: string, kind: PageKind, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements })
const ph = (id: string, x: number): Element => ({ id, type: 'photo', box: { x, y: 30, w: 30, h: 30 }, rotation: 0, photoId: `${id}.jpg`, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' })

function setup(content: Element[], spread = 2) {
  const book: Book = {
    ...newBook('T', 'A'),
    pages: [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content'), pg('c2', 'content', content), pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back')],
  }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} initialSpread={spread} />
    </BookProvider>,
  )
  return { ...r, api: () => api, book: () => api.book, c2: () => api.book.pages.find((p) => p.id === 'c2')! }
}

describe('page layout panel', () => {
  it('offers Edge to edge for one photo, previewed from the bleed line', () => {
    const t = setup([ph('a', 10)])
    const group = t.getByRole('group', { name: 'Layout' })
    const buttons = within(group).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['Full page', 'Framed centre', 'Edge to edge', 'Scattered', 'Across both pages'])
    const rect = buttons[2].querySelector('rect.tb-layout__cell')!
    expect(Number(rect.getAttribute('x'))).toBe(-t.book().bleed)
  })

  it('offers the layouts for the photo count as plain buttons with hidden previews', () => {
    const t = setup([ph('a', 10), ph('b', 50), ph('c', 90)])
    const group = t.getByRole('group', { name: 'Layout' })
    const buttons = within(group).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['One big, two small', 'Three in a row', 'Scattered'])
    expect(within(group).queryAllByRole('radio')).toHaveLength(0)
    expect(buttons.every((b) => b.getAttribute('aria-pressed') === null && b.getAttribute('aria-checked') === null)).toBe(true)
    const svgs = group.querySelectorAll('svg')
    expect(svgs).toHaveLength(3)
    expect(Array.from(svgs).every((s) => s.getAttribute('aria-hidden') === 'true')).toBe(true)
  })

  it('applies a layout in one undo step and arrow keys do nothing', () => {
    const t = setup([ph('a', 10), ph('b', 50), ph('c', 90)])
    const before = t.c2()
    const btn = within(t.getByRole('group', { name: 'Layout' })).getByRole('button', { name: 'Three in a row' })
    btn.focus()
    fireEvent.keyDown(btn, { key: 'ArrowRight' })
    expect(t.c2()).toBe(before)
    fireEvent.click(btn)
    expect(t.c2()).not.toBe(before)
    expect(t.c2().elements.map((e) => e.id)).toEqual(['a', 'b', 'c'])
    act(() => t.api().undo())
    expect(t.c2()).toEqual(before)
    expect(t.api().canUndo).toBe(false)
  })

  it('shows no Layout group without layout photos, or on the cover', () => {
    const t = setup([])
    expect(t.queryByRole('group', { name: 'Layout' })).toBeNull()
    t.unmount()
    const u = setup([ph('a', 10)], 0)
    expect(u.queryByRole('group', { name: 'Layout' })).toBeNull()
  })

  describe('Across both pages', () => {
    it('is offered after the other layouts when the facing page is empty, and applies makePanorama', () => {
      const t = setup([ph('a', 10)])
      const buttons = within(t.getByRole('group', { name: 'Layout' })).getAllByRole('button')
      expect(buttons.map((b) => b.textContent)).toEqual(['Full page', 'Framed centre', 'Edge to edge', 'Scattered', 'Across both pages'])
      fireEvent.click(buttons[4])
      const c1 = t.book().pages.find((p) => p.id === 'c1')!
      expect(c1.elements[0]).toMatchObject({ type: 'photo', panorama: { half: 'left' } })
      expect(t.c2().elements[0]).toMatchObject({ type: 'photo', panorama: { half: 'right' } })
    })

    it('is not offered when the facing page has a photo', () => {
      const t = setup([ph('a', 10)])
      act(() => t.api().apply((b) => ({ ...b, pages: b.pages.map((p) => (p.id === 'c1' ? { ...p, elements: [ph('z', 5)] } : p)) })))
      expect(within(t.getByRole('group', { name: 'Layout' })).queryByRole('button', { name: 'Across both pages' })).toBeNull()
    })

    it('shows no layout buttons on a page holding a half', () => {
      const t = setup([ph('a', 10)])
      act(() => t.api().apply(makePanorama('c2')))
      expect(t.queryByRole('group', { name: 'Layout' })).toBeNull()
    })
  })
})
