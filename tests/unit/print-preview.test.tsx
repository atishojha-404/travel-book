// @vitest-environment happy-dom
// "How it will print": a screen-only dimming of the pages, never of the selection chrome, never saved.
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Book, Element, Page, PageKind } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

const FILTER = 'brightness(0.88) saturate(0.9)'
const pg = (id: string, kind: PageKind, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements })
const photo: Element = { id: 'e1', type: 'photo', box: { x: 30, y: 30, w: 90, h: 108 }, rotation: 0, photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: '' }

function setup() {
  const book: Book = {
    ...newBook('T', 'A'),
    photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: '2024-11-02T08:00:00' }],
    pages: [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content', [photo]), pg('c2', 'content'), pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back')],
  }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} initialSpread={2} />
    </BookProvider>,
  )
  const toggle = () => r.getByRole('button', { name: 'How it will print' })
  const dimmed = () => Array.from(r.container.querySelectorAll<HTMLElement>('[data-print-dim]'))
  return { ...r, api: () => api, toggle, dimmed, book }
}

describe('How it will print', () => {
  it('toggles a dimming filter on the page content and a label, and back off', () => {
    const t = setup()
    expect(t.toggle().getAttribute('aria-pressed')).toBe('false')
    expect(t.dimmed()).toHaveLength(0)
    expect(t.queryByText('Roughly how it will look on paper')).toBeNull()
    fireEvent.click(t.toggle())
    expect(t.toggle().getAttribute('aria-pressed')).toBe('true')
    expect(t.dimmed().length).toBeGreaterThan(0)
    for (const d of t.dimmed()) expect(getComputedStyle(d).filter).toBe(FILTER)
    expect(t.queryByText('Roughly how it will look on paper')).toBeTruthy()
    fireEvent.click(t.toggle())
    expect(t.toggle().getAttribute('aria-pressed')).toBe('false')
    expect(t.dimmed()).toHaveLength(0)
    expect(t.queryByText('Roughly how it will look on paper')).toBeNull()
  })

  it('dims the paper and the photo, but never the selection outline or handles; a photo still selects', () => {
    const t = setup()
    fireEvent.click(t.toggle())
    const el = t.container.querySelector('[data-testid="el"][data-id="e1"]') as HTMLElement
    fireEvent.pointerDown(el, { clientX: 0, clientY: 0, button: 0, pointerId: 1 })
    fireEvent.pointerUp(el, { clientX: 0, clientY: 0, pointerId: 1 })
    expect(el.getAttribute('data-selected')).toBe('true')
    expect(el.querySelector('[data-handle]')).toBeTruthy()
    // the paper (page-level) and the photo's content are dimmed...
    expect(t.dimmed().some((d) => d.getAttribute('data-print-dim') === 'paper')).toBe(true)
    expect(el.querySelector('[data-print-dim]')).toBeTruthy()
    // ...but no filter sits on the box that holds the outline, nor on any ancestor of a handle
    for (let n: HTMLElement | null = el.querySelector('[data-handle]'); n && n !== t.container; n = n.parentElement) {
      expect(getComputedStyle(n).filter === '' || getComputedStyle(n).filter === 'none').toBe(true)
    }
  })

  it('changes nothing in the book', () => {
    const t = setup()
    const before = t.api().book
    fireEvent.click(t.toggle())
    expect(t.api().book).toBe(before)
    expect(t.api().canUndo).toBe(false)
    fireEvent.click(t.toggle())
    expect(t.api().book).toBe(before)
  })
})
