// @vitest-environment happy-dom
import { act, cleanup, createEvent, fireEvent, render, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Book, Element, Page } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { updateElement } from '../../src/core/ops'
import { makePanorama } from '../../src/core/layout/panorama'
import { pickTapeColor } from '../../src/core/styles'
import { LIMITS } from '../../src/core/serialize'
import { POLAROID_CAPTION_MM } from '../../src/core/style'
import { createAssetSource, type AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { MIN_SIZE_MM } from '../../src/ui/Editor/ElementBox'
import { ArrangementContext } from '../../src/ui/arrangement'
import { TouchProvider } from '../../src/ui/touch'
import { UndoRedo } from '../../src/ui/UndoRedo'
import { STICKER_MIME, type StickerDef } from '../../src/ui/stickers'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => { cleanup(); vi.useRealTimers() })

const STICKERS: StickerDef[] = [{ id: 'tw:1f3d4', label: 'Snow-capped mountain', category: 'outdoors', file: '1f3d4.svg' }]
const tape = (id: string): Element => ({ id, type: 'tape', box: { x: 10, y: 20, w: 30, h: 10 }, rotation: 0, color: '#f4d03f' })
const page = (id: string, elements: Element[] = []): Page => ({ id, kind: 'content', background: 'lined', elements })

function fakeAssets(): AssetSource & { saveUserSticker: ReturnType<typeof vi.fn> } {
  return {
    photoUrl: async () => null,
    userStickerUrl: async () => null,
    saveUserSticker: vi.fn(async (f: File) => ({ id: 'u1', relPath: `stickers/u1.${f.name.split('.').pop()}` })),
  }
}

function setup(elements: Element[] = [tape('e1')], save = vi.fn(async () => {}), theme?: Book['theme']) {
  const base = newBook('T', 'A')
  const book: Book = { ...base, theme: theme ?? base.theme, pages: [page('p1', elements), page('p2'), page('p3'), page('p4')] }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets = fakeAssets()
  const r = render(
    <BookProvider initial={book} folderKey="k" save={save}>
      <Probe />
      <UndoRedo />
      <Editor assets={assets} scale={5} stickers={STICKERS} />
    </BookProvider>,
  )
  const el = (id: string) => r.container.querySelector(`[data-testid="el"][data-id="${id}"]`) as HTMLElement
  const find = (id: string) => api.book.pages[0].elements.find((e) => e.id === id)
  const select = (id: string) => { fireEvent.pointerDown(el(id), { clientX: 0, clientY: 0, button: 0, pointerId: 1 }); fireEvent.pointerUp(el(id), { clientX: 0, clientY: 0, pointerId: 1 }) }
  return { ...r, api: () => api, el, find, select, assets, save }
}

describe('ElementBox', () => {
  it('drag moves element by mm', () => {
    const t = setup()
    const e = t.el('e1')
    fireEvent.pointerDown(e, { clientX: 100, clientY: 100, button: 0, pointerId: 1 })
    fireEvent.pointerMove(e, { clientX: 150, clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(e, { clientX: 150, clientY: 100, pointerId: 1 })
    expect(t.find('e1')!.box).toEqual({ x: 20, y: 20, w: 30, h: 10 }) // 50 px at 5 px/mm = 10 mm
    expect(t.api().canUndo).toBe(true)
  })

  it('a click without movement does not add an undo step', () => {
    const t = setup()
    t.select('e1')
    expect(t.api().canUndo).toBe(false)
  })

  it('a selected photo on the bleed box keeps its four corner handles and rotate handle outside the trim clip', () => {
    const edge: Element = { id: 'ph', type: 'photo', box: { x: -3, y: -3, w: 209.2, h: 209.2 }, rotation: 0, photoId: 'x', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' }
    const t = setup([edge])
    t.select('ph')
    const box = t.el('ph')
    const clip = box.querySelector('[data-testid="el-clip"]') as HTMLElement
    expect(clip.style.clipPath).toContain('polygon(')
    expect(box.style.clipPath).toBe('')
    for (const hnd of ['nw', 'ne', 'sw', 'se', 'rotate']) {
      const h = box.querySelector(`[data-handle="${hnd}"]`)
      expect(h, hnd).toBeTruthy()
      expect(clip.contains(h)).toBe(false)
    }
  })

  it('the trim clip follows the live box while dragging', () => {
    const edge: Element = { id: 'ph', type: 'photo', box: { x: -3, y: -3, w: 209.2, h: 209.2 }, rotation: 0, photoId: 'x', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' }
    const t = setup([edge])
    const e = t.el('ph')
    const clip = () => (e.querySelector('[data-testid="el-clip"]') as HTMLElement).style.clipPath
    const before = clip()
    expect(before).toContain('polygon(')
    fireEvent.pointerDown(e, { clientX: 100, clientY: 100, button: 0, pointerId: 1 })
    fireEvent.pointerMove(e, { clientX: 150, clientY: 100, pointerId: 1 })
    expect(clip()).toContain('polygon(')
    expect(clip()).not.toBe(before)
    fireEvent.pointerUp(e, { clientX: 150, clientY: 100, pointerId: 1 })
  })

  it('rotate handle sets rotation', () => {
    const t = setup()
    t.select('e1')
    const h = t.el('e1').querySelector('[data-handle="rotate"]') as HTMLElement
    expect(h).toBeTruthy()
    // happy-dom has no layout: the element's client rect centre is (0, 0).
    fireEvent.pointerDown(h, { clientX: 0, clientY: -50, button: 0, pointerId: 2 })
    fireEvent.pointerMove(h, { clientX: 50, clientY: 0, pointerId: 2 })
    fireEvent.pointerUp(h, { clientX: 50, clientY: 0, pointerId: 2 })
    expect(t.find('e1')!.rotation).toBe(90)
  })

  it('corner drag with Shift resizes keeping the aspect ratio', () => {
    const t = setup()
    t.select('e1')
    const h = t.el('e1').querySelector('[data-handle="se"]') as HTMLElement
    fireEvent.pointerDown(h, { clientX: 0, clientY: 0, button: 0, pointerId: 3 })
    fireEvent.pointerMove(h, { clientX: 150, clientY: 0, pointerId: 3, shiftKey: true })
    fireEvent.pointerUp(h, { clientX: 150, clientY: 0, pointerId: 3, shiftKey: true })
    const b = t.find('e1')!.box
    expect(b.w).toBeCloseTo(60) // +30 mm
    expect(b.h).toBeCloseTo(20) // aspect 3:1 kept
    expect(b.x).toBeCloseTo(10) // top-left corner stays put
    expect(b.y).toBeCloseTo(20)
  })

  it('a piece keeps its aspect when resized without Shift, down to the minimum size', () => {
    const piece: Element = { id: 'pc', type: 'piece', kind: 'boarding', box: { x: 10, y: 20, w: 96, h: 40 }, rotation: 0, fields: {}, color: '#2a8c82' }
    const t = setup([piece])
    const drag = (dx: number, dy: number) => {
      t.select('pc')
      const h = t.el('pc').querySelector('[data-handle="se"]') as HTMLElement
      fireEvent.pointerDown(h, { clientX: 0, clientY: 0, button: 0, pointerId: 3 })
      fireEvent.pointerMove(h, { clientX: dx, clientY: dy, pointerId: 3 })
      fireEvent.pointerUp(h, { clientX: dx, clientY: dy, pointerId: 3 })
      return t.find('pc')!.box
    }
    let b = drag(-100, -150) // -20 mm across (-21%), -30 mm down (-75%): the larger relative change wins
    expect(b.w / b.h).toBeCloseTo(96 / 40)
    expect(b.h).toBeCloseTo(10)
    expect(b.x).toBeCloseTo(10)
    expect(b.y).toBeCloseTo(20)
    b = drag(-2000, -2000) // far past the corner: the short side stops at the minimum
    expect(b.h).toBeCloseTo(MIN_SIZE_MM)
    expect(b.w / b.h).toBeCloseTo(96 / 40)
  })

  it('a QR code stays square from any corner, stops at 15 mm and keeps the far corner', () => {
    const code: Element = { id: 'qq', type: 'qr', box: { x: 50, y: 50, w: 30, h: 36 }, rotation: 0, url: 'https://youtu.be/x', caption: 'Scan to watch' }
    const t = setup([code])
    const drag = (corner: string, dx: number, dy: number) => {
      t.select('qq')
      const h = t.el('qq').querySelector(`[data-handle="${corner}"]`) as HTMLElement
      fireEvent.pointerDown(h, { clientX: 0, clientY: 0, button: 0, pointerId: 4 })
      fireEvent.pointerMove(h, { clientX: dx, clientY: dy, pointerId: 4 })
      fireEvent.pointerUp(h, { clientX: dx, clientY: dy, pointerId: 4 })
      return t.find('qq')!.box
    }
    let b = drag('nw', -50, -10) // 10 mm out to the left: 40 wide, the bottom-right corner (80, 86) stays
    expect(b.w).toBeCloseTo(40)
    expect(b.h).toBeCloseTo(46)
    expect(b.x + b.w).toBeCloseTo(80)
    expect(b.y + b.h).toBeCloseTo(86)
    b = drag('se', -2000, -2000) // far past the corner: 15 mm wide, caption strip on top of it
    expect(b.w).toBeCloseTo(15)
    expect(b.h).toBeCloseTo(21)
    expect(b.x).toBeCloseTo(40)
    expect(b.y).toBeCloseTo(40)
  })

  it.each([8, 90])('a QR code rotated %i degrees keeps the opposite corner fixed and the box rule from every corner', (rot) => {
    const corners = { nw: [-1, -1], ne: [1, -1], sw: [-1, 1], se: [1, 1] } as const
    const a = (rot * Math.PI) / 180
    const at = (b: { x: number; y: number; w: number; h: number }, sx: number, sy: number) => {
      const lx = (sx * b.w) / 2, ly = (sy * b.h) / 2
      return [b.x + b.w / 2 + lx * Math.cos(a) - ly * Math.sin(a), b.y + b.h / 2 + lx * Math.sin(a) + ly * Math.cos(a)]
    }
    for (const [corner, [sx, sy]] of Object.entries(corners)) {
      for (const [dx, dy] of [[60, 20], [-3000, -3000]]) {
        const code: Element = { id: 'qq', type: 'qr', box: { x: 60, y: 60, w: 30, h: 36 }, rotation: rot, url: 'https://youtu.be/x', caption: 'Scan to watch' }
        const t = setup([code])
        const before = t.find('qq')!.box
        t.select('qq')
        const h = t.el('qq').querySelector(`[data-handle="${corner}"]`) as HTMLElement
        fireEvent.pointerDown(h, { clientX: 0, clientY: 0, button: 0, pointerId: 5 })
        fireEvent.pointerMove(h, { clientX: dx, clientY: dy, pointerId: 5 })
        fireEvent.pointerUp(h, { clientX: dx, clientY: dy, pointerId: 5 })
        const b = t.find('qq')!.box
        expect(b.w).toBeGreaterThanOrEqual(15 - 1e-9)
        expect(b.h).toBeCloseTo(b.w + 6)
        const [fx0, fy0] = at(before, -sx, -sy), [fx1, fy1] = at(b, -sx, -sy)
        expect(fx1).toBeCloseTo(fx0)
        expect(fy1).toBeCloseTo(fy0)
        t.unmount()
      }
    }
  }, 30_000) // many renders and drags; slow on a busy machine

  it('a piece shrinks when a corner is dragged straight in along one axis, and grows when dragged out', () => {
    const piece: Element = { id: 'pc', type: 'piece', kind: 'boarding', box: { x: 10, y: 20, w: 96, h: 40 }, rotation: 0, fields: {}, color: '#2a8c82' }
    const drag = (dx: number, dy: number) => {
      const t = setup([piece])
      t.select('pc')
      const h = t.el('pc').querySelector('[data-handle="se"]') as HTMLElement
      fireEvent.pointerDown(h, { clientX: 0, clientY: 0, button: 0, pointerId: 3 })
      fireEvent.pointerMove(h, { clientX: dx, clientY: dy, pointerId: 3 })
      fireEvent.pointerUp(h, { clientX: dx, clientY: dy, pointerId: 3 })
      const b = t.find('pc')!.box
      cleanup()
      return b
    }
    let b = drag(-200, 0) // 40 mm in, across
    expect(b.w).toBeCloseTo(56)
    expect(b.h).toBeCloseTo(40 * 56 / 96)
    b = drag(0, -100) // 20 mm in, down
    expect(b.h).toBeCloseTo(20)
    expect(b.w).toBeCloseTo(48)
    b = drag(100, 0) // 20 mm out, across
    expect(b.w).toBeCloseTo(116)
    expect(b.h).toBeCloseTo(40 * 116 / 96)
    expect(b.x).toBeCloseTo(10)
    expect(b.y).toBeCloseTo(20)
  })

  it('Shift still keeps the aspect of other elements, also when shrinking along one axis', () => {
    const t = setup()
    t.select('e1')
    const h = t.el('e1').querySelector('[data-handle="se"]') as HTMLElement
    fireEvent.pointerDown(h, { clientX: 0, clientY: 0, button: 0, pointerId: 3 })
    fireEvent.pointerMove(h, { clientX: -75, clientY: 0, pointerId: 3, shiftKey: true })
    fireEvent.pointerUp(h, { clientX: -75, clientY: 0, pointerId: 3, shiftKey: true })
    const b = t.find('e1')!.box
    expect(b.w).toBeCloseTo(15) // -15 mm
    expect(b.h).toBeCloseTo(5) // 3:1 kept
  })

  it('without Shift, other elements resize freely', () => {
    const t = setup()
    t.select('e1')
    const h = t.el('e1').querySelector('[data-handle="se"]') as HTMLElement
    fireEvent.pointerDown(h, { clientX: 0, clientY: 0, button: 0, pointerId: 3 })
    fireEvent.pointerMove(h, { clientX: -75, clientY: 0, pointerId: 3 })
    fireEvent.pointerUp(h, { clientX: -75, clientY: 0, pointerId: 3 })
    expect(t.find('e1')!.box).toMatchObject({ w: 15, h: 10 })
  })

  it('delete key removes selected', () => {
    const t = setup([tape('e1'), tape('e2')])
    t.select('e1')
    fireEvent.keyDown(t.el('e1'), { key: 'Delete' })
    expect(t.api().book.pages[0].elements.map((e) => e.id)).toEqual(['e2'])
  })

  it('undo after delete restores', () => {
    const t = setup([tape('e1'), tape('e2')])
    t.select('e1')
    fireEvent.keyDown(t.el('e1'), { key: 'Delete' })
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    expect(t.api().book.pages[0].elements.map((e) => e.id)).toEqual(['e1', 'e2'])
    fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: true })
    expect(t.api().book.pages[0].elements.map((e) => e.id)).toEqual(['e2'])
  })

  it('arrow keys nudge 1 mm, Shift 5 mm', () => {
    const t = setup()
    t.select('e1')
    fireEvent.keyDown(t.el('e1'), { key: 'ArrowRight' })
    fireEvent.keyDown(t.el('e1'), { key: 'ArrowDown', shiftKey: true })
    expect(t.find('e1')!.box).toMatchObject({ x: 11, y: 25 })
  })

  it('double-click on text edits it inline', () => {
    const txt: Element = { id: 't1', type: 'text', box: { x: 10, y: 10, w: 80, h: 12 }, rotation: 0, text: 'Day 1', font: 'caveat', sizePt: 20, color: '#2b3a67', align: 'left' }
    const t = setup([txt])
    fireEvent.doubleClick(t.el('t1'))
    const ta = t.el('t1').querySelector('textarea') as HTMLTextAreaElement
    fireEvent.change(ta, { target: { value: 'Day one' } })
    fireEvent.blur(ta)
    expect(t.find('t1')).toMatchObject({ text: 'Day one' })
  })

  it('text fields are capped at the length a project file accepts', () => {
    const txt: Element = { id: 't1', type: 'text', box: { x: 10, y: 10, w: 80, h: 12 }, rotation: 0, text: 'Day 1', font: 'caveat', sizePt: 20, color: '#2b3a67', align: 'left' }
    const photo: Element = { id: 'p1', type: 'photo', box: { x: 10, y: 40, w: 60, h: 72 }, rotation: 0, photoId: 'x', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: '' }
    const t = setup([txt, photo])
    t.select('t1')
    expect((t.getByRole('textbox', { name: 'Text' }) as HTMLTextAreaElement).maxLength).toBe(LIMITS.stringChars)
    fireEvent.doubleClick(t.el('t1'))
    expect((t.el('t1').querySelector('textarea') as HTMLTextAreaElement).maxLength).toBe(LIMITS.stringChars)
    fireEvent.keyDown(t.el('t1').querySelector('textarea')!, { key: 'Escape' })
    t.select('p1')
    expect((t.getByRole('textbox', { name: 'Caption' }) as HTMLInputElement).maxLength).toBe(LIMITS.stringChars)
  })

  describe('inline caption editor matches the book style', () => {
    const photo: Element = { id: 'p1', type: 'photo', box: { x: 10, y: 40, w: 60, h: 72 }, rotation: 0, photoId: 'x', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: 'Hi' }
    const editor = (theme: Book['theme']) => {
      const t = setup([photo], undefined, theme)
      fireEvent.doubleClick(t.el('p1'))
      return t.el('p1').querySelector('textarea') as HTMLTextAreaElement
    }
    // At scale 5 px/mm.
    it('Diary keeps Caveat in ink blue at the full caption size', () => {
      const ta = editor('diary')
      expect(ta.style.fontFamily).toContain('Caveat')
      expect(ta.style.color).toMatch(/#2b3a67|rgb\(43, 58, 103\)/i)
      expect(ta.style.fontSize).toBe(`${POLAROID_CAPTION_MM * 5}px`)
    })
    it('Minimal types in Nunito, near-black, scaled like the caption', () => {
      const ta = editor('minimal')
      expect(ta.style.fontFamily).toContain('Nunito')
      expect(ta.style.color).toMatch(/#222222|rgb\(34, 34, 34\)/i)
      expect(parseFloat(ta.style.fontSize)).toBeCloseTo(POLAROID_CAPTION_MM * 0.8 * 5)
    })
    it('Vintage types in Special Elite, brown', () => {
      const ta = editor('vintage')
      expect(ta.style.fontFamily).toContain('Special Elite')
      expect(ta.style.color).toMatch(/#5a3e2b|rgb\(90, 62, 43\)/i)
      expect(parseFloat(ta.style.fontSize)).toBeCloseTo(POLAROID_CAPTION_MM * 0.8 * 5)
    })
  })

  it('sticker drop adds sticker at drop point', () => {
    const t = setup([])
    const pg = t.container.querySelector('[data-testid="page"][data-page-id="p1"]') as HTMLElement
    const dataTransfer = { types: [STICKER_MIME], getData: (k: string) => (k === STICKER_MIME ? 'tw:1f3d4' : ''), dropEffect: 'copy' }
    // happy-dom's DragEvent ignores clientX/Y in its init dict, so set them on the event.
    const at = (ev: Event) => Object.defineProperties(ev, { clientX: { value: 100 }, clientY: { value: 75 } })
    fireEvent(pg, at(createEvent.dragOver(pg, { dataTransfer })))
    fireEvent(pg, at(createEvent.drop(pg, { dataTransfer })))
    const els = t.api().book.pages[0].elements
    expect(els).toHaveLength(1)
    const s = els[0]
    expect(s).toMatchObject({ type: 'sticker', stickerId: 'tw:1f3d4' })
    expect(s.box.x + s.box.w / 2).toBeCloseTo(20) // page origin at client (0, 0) in happy-dom
    expect(s.box.y + s.box.h / 2).toBeCloseTo(15)
  })

  it('uploaded sticker is added to userStickers', async () => {
    const t = setup([])
    const file = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'mine.svg', { type: 'image/svg+xml' })
    await userEvent.upload(t.getByLabelText('Upload sticker'), file)
    await waitFor(() => expect(t.api().book.userStickers).toEqual([{ id: 'u1', relPath: 'stickers/u1.svg' }]))
    expect(t.assets.saveUserSticker).toHaveBeenCalledWith(file)
  })
})

describe('editor keyboard without element focus', () => {
  it('Delete removes a sticker just added from the tray', () => {
    const t = setup([])
    fireEvent.click(t.getByRole('button', { name: 'Snow-capped mountain' }))
    expect(t.api().book.pages[0].elements).toHaveLength(1)
    ;(document.activeElement as HTMLElement | null)?.blur()
    fireEvent.keyDown(document.body, { key: 'Delete' })
    expect(t.api().book.pages[0].elements).toHaveLength(0)
  })

  it('Add text, Add stamp and Add tape use the book style\'s defaults', () => {
    const t = setup([])
    const add = (name: string) => { fireEvent.click(t.getByRole('button', { name })); return t.api().book.pages[0].elements.at(-1)! }
    expect(add('Add text')).toMatchObject({ font: 'caveat', sizePt: 22, color: '#3b3a36' })
    expect(add('Add stamp')).toMatchObject({ color: '#b5452f' })
    expect(add('Add tape')).toMatchObject({ color: '#f4d03f' })
    act(() => t.api().apply((b) => ({ ...b, theme: 'scrapbook' })))
    expect(add('Add text')).toMatchObject({ font: 'amatic', sizePt: 22 * 1.25, color: '#2b3a67' })
    expect(add('Add stamp')).toMatchObject({ color: '#2a8c82' })
    const tp = add('Add tape')
    expect(tp.type === 'tape' && tp.color).toBe(pickTapeColor('scrapbook', tp.id))
  })

  it('arrow keys nudge an element just added from the toolbar', () => {
    const t = setup([])
    fireEvent.click(t.getByRole('button', { name: 'Add tape' }))
    const before = t.api().book.pages[0].elements[0].box
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    expect(t.api().book.pages[0].elements[0].box.x).toBeCloseTo(before.x - 1)
  })

  it('keys typed into an inspector field do not delete or nudge the element', () => {
    const t = setup()
    t.select('e1')
    const rot = t.getByLabelText('Rotation (°)')
    fireEvent.keyDown(rot, { key: 'Backspace' })
    fireEvent.keyDown(rot, { key: 'ArrowUp' })
    expect(t.find('e1')!.box).toMatchObject({ x: 10, y: 20 })
  })

  it('a click that jitters under 3 px creates no undo step', () => {
    const t = setup()
    const e = t.el('e1')
    fireEvent.pointerDown(e, { clientX: 100, clientY: 100, button: 0, pointerId: 1 })
    fireEvent.pointerMove(e, { clientX: 101, clientY: 101, pointerId: 1 })
    fireEvent.pointerUp(e, { clientX: 102, clientY: 100, pointerId: 1 })
    expect(t.find('e1')!.box).toEqual({ x: 10, y: 20, w: 30, h: 10 })
    expect(t.api().canUndo).toBe(false)
    const h = t.el('e1').querySelector('[data-handle="rotate"]') as HTMLElement
    fireEvent.pointerDown(h, { clientX: 0, clientY: -50, button: 0, pointerId: 2 })
    fireEvent.pointerUp(h, { clientX: 2, clientY: -50, pointerId: 2 })
    expect(t.find('e1')!.rotation).toBe(0)
    expect(t.api().canUndo).toBe(false)
  })

  it('a burst of arrow nudges is one undo step', () => {
    const t = setup()
    t.select('e1')
    for (let i = 0; i < 4; i++) fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(t.find('e1')!.box.x).toBe(14)
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    expect(t.find('e1')!.box.x).toBe(10)
    expect(t.api().canUndo).toBe(false)
  })
})

describe('useBook', () => {
  it('retries a failed autosave on the next flush', async () => {
    vi.useFakeTimers()
    const save = vi.fn().mockRejectedValueOnce(new Error('quota')).mockResolvedValue(undefined)
    const t = setup([tape('e1')], save)
    act(() => t.api().apply(updateElement('p1', 'e1', { rotation: 3 })))
    await act(async () => { vi.advanceTimersByTime(1000) })
    expect(save).toHaveBeenCalledTimes(1)
    expect(t.api().saveState).toBe('error')
    await act(async () => { window.dispatchEvent(new Event('pagehide')) })
    expect(save).toHaveBeenCalledTimes(2)
    expect(t.api().saveState).toBe('saved')
  })

  it('autosaves 1 s after the last edit', async () => {
    vi.useFakeTimers()
    const save = vi.fn(async () => {})
    const t = setup([tape('e1')], save)
    act(() => t.api().apply(updateElement('p1', 'e1', { rotation: 3 })))
    act(() => { vi.advanceTimersByTime(600) })
    act(() => t.api().apply(updateElement('p1', 'e1', { rotation: 4 })))
    act(() => { vi.advanceTimersByTime(900) })
    expect(save).not.toHaveBeenCalled()
    await act(async () => { vi.advanceTimersByTime(200) })
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]).toEqual(['k', t.api().book])
  })
})

describe('createAssetSource.saveUserSticker', () => {
  const folder = (canWrite: boolean) => ({
    name: 'trip', canWrite, listVersionFiles: async () => [], removeVersionFile: async () => {},
    list: async function* () {},
    readText: async () => null,
    writeFile: vi.fn(async () => {}),
    getFile: async () => null,
  })

  it('keeps it in IndexedDB only, even in a writable folder: Save copies it to <trip>/stickers/ if the book still uses it', async () => {
    const f = folder(true)
    const put = vi.fn(async () => {})
    const a = createAssetSource({ folder: f, folderKey: 'k', putSticker: put, getSticker: async () => null })
    const file = new File(['x'], 'pic.PNG', { type: 'image/png' })
    const s = await a.saveUserSticker(file)
    expect(s.relPath).toBe(`stickers/${s.id}.png`)
    expect(put).toHaveBeenCalledWith('k', s.id, file)
    expect(f.writeFile).not.toHaveBeenCalled() // an upload that is undone leaves nothing in the trip folder
  })

  it('takes the extension from the MIME type, not the file name', async () => {
    const f = folder(true)
    const a = createAssetSource({ folder: f, folderKey: 'k', putSticker: async () => {}, getSticker: async () => null })
    const s = await a.saveUserSticker(new File(['x'], 'trick.html', { type: 'image/svg+xml' }))
    expect(s.relPath).toBe(`stickers/${s.id}.svg`)
    await expect(a.saveUserSticker(new File(['x'], 'x.png', { type: 'text/html' }))).rejects.toThrow(/PNG or SVG/)
  })

  it('keeps the sticker in IndexedDB only when the folder is read-only', async () => {
    const f = folder(false)
    const put = vi.fn(async () => {})
    const a = createAssetSource({ folder: f, folderKey: 'k', putSticker: put, getSticker: async () => null })
    const file = new File(['x'], 'pic.svg', { type: 'image/svg+xml' })
    const s = await a.saveUserSticker(file)
    expect(f.writeFile).not.toHaveBeenCalled()
    expect(put).toHaveBeenCalledWith('k', s.id, file)
  })
})

describe('a doodle element', () => {
  it('is named "Doodle element" and keeps its aspect when a corner is dragged', () => {
    const d: Element = { id: 'dd', type: 'doodle', rotation: 0, box: { x: 10, y: 20, w: 60, h: 30 },
      strokes: [{ color: '#222222', width: 0.02, pts: [0, 0, 1, 1] }] }
    const t = setup([d])
    expect(t.el('dd').getAttribute('aria-label')).toBe('Doodle element')
    t.select('dd')
    const h = t.el('dd').querySelector('[data-handle="se"]') as HTMLElement
    fireEvent.pointerDown(h, { clientX: 0, clientY: 0, button: 0, pointerId: 3 })
    fireEvent.pointerMove(h, { clientX: 60, clientY: 5, pointerId: 3 })
    fireEvent.pointerUp(h, { clientX: 60, clientY: 5, pointerId: 3 })
    const b = t.find('dd')!.box
    expect(b.w / b.h).toBeCloseTo(2)
    expect(b.w).not.toBeCloseTo(60)
  })
})

describe('panorama halves in the editor', () => {
  const photo: Element = { id: 'ph', type: 'photo', box: { x: 10, y: 30, w: 40, h: 30 }, rotation: 0, photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' }
  // Pages: cover, crew, p1 (index 2, right), then p2/p3 (indices 3, 4) on spread 2.
  function pano() {
    const base = newBook('T', 'A')
    const book: Book = { ...base, pages: [{ id: 'cv', kind: 'cover', background: 'lined', elements: [] }, { id: 'cr', kind: 'crew', background: 'lined', elements: [] }, page('p0'), page('p1', [photo]), page('p2'), page('p3')] }
    let api!: ReturnType<typeof useBook>
    function Probe() { api = useBook(); return null }
    const r = render(
      <BookProvider initial={book} folderKey="k" save={vi.fn(async () => {})}>
        <Probe />
        <Editor assets={fakeAssets()} scale={5} stickers={[]} initialSpread={2} />
      </BookProvider>,
    )
    act(() => api.apply(makePanorama('p1')))
    const half = () => r.container.querySelector('[data-testid="el"][data-id="ph"]') as HTMLElement
    const select = () => { fireEvent.pointerDown(half(), { clientX: 0, clientY: 0, button: 0, pointerId: 1 }); fireEvent.pointerUp(half(), { clientX: 0, clientY: 0, pointerId: 1 }) }
    return { ...r, api: () => api, half, select }
  }

  it('selects with no handles and does not move on drag', () => {
    const t = pano()
    t.select()
    expect(t.half().hasAttribute('data-selected')).toBe(true)
    expect(t.container.querySelectorAll('[data-handle]')).toHaveLength(0)
    const before = t.api().book
    fireEvent.pointerDown(t.half(), { clientX: 100, clientY: 100, button: 0, pointerId: 1 })
    fireEvent.pointerMove(t.half(), { clientX: 150, clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(t.half(), { clientX: 150, clientY: 100, pointerId: 1 })
    expect(t.api().book).toBe(before)
  })

  it('draws a selected half\'s ring inside the trim, and none when it is not selected', () => {
    const t = pano()
    expect(t.queryByTestId('half-ring')).toBeNull()
    t.select()
    const ring = t.getByTestId('half-ring')
    const { trim, bleed } = t.api().book
    // The left half's box starts one bleed left of the page and ends past the trim: the ring is the page's own part.
    expect(parseFloat(ring.style.left)).toBeCloseTo(bleed * 5)
    expect(parseFloat(ring.style.top)).toBeCloseTo(bleed * 5)
    expect(parseFloat(ring.style.width)).toBeCloseTo(trim.w * 5)
    expect(parseFloat(ring.style.height)).toBeCloseTo(trim.h * 5)
    expect(t.half().style.boxShadow).toBe('')
  })

  it('does not lift a selected half above its page (no z-index)', () => {
    const t = pano()
    t.select()
    expect(t.half().style.zIndex).toBe('')
  })

  it('ignores arrow keys but Delete removes both halves', () => {
    const t = pano()
    t.select()
    const before = t.api().book
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(t.api().book).toBe(before)
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(t.api().book.pages.flatMap((p) => p.elements.filter((e) => e.type === 'photo'))).toHaveLength(0)
  })

  it('Inspector: no frame picker, crop and filters present, Back to one page unmakes it', () => {
    const t = pano()
    t.select()
    expect(t.queryByRole('radiogroup', { name: 'Frame' })).toBeNull()
    expect(t.getByRole('button', { name: 'Adjust crop' })).toBeTruthy()
    expect(t.getByRole('radiogroup', { name: 'Filter' })).toBeTruthy()
    fireEvent.click(t.getByRole('button', { name: 'Back to one page' }))
    const photos = t.api().book.pages.flatMap((p) => p.elements.filter((e) => e.type === 'photo'))
    expect(photos).toHaveLength(1)
    expect(photos[0]).not.toHaveProperty('panorama')
  })

  it('draws a fold line on a panorama spread only', () => {
    const t = pano()
    expect(t.getAllByTestId('fold-line')).toHaveLength(1)
    cleanup()
    const base = newBook('T', 'A')
    const book: Book = { ...base, pages: [page('a'), page('b'), page('c'), page('d')] }
    const r = render(<BookProvider initial={book} folderKey="k" save={vi.fn(async () => {})}><Editor assets={fakeAssets()} scale={5} stickers={[]} initialSpread={1} /></BookProvider>)
    expect(r.queryAllByTestId('fold-line')).toHaveLength(0)
  })
})

describe('by finger', () => {
  const photo = (over: Partial<Element> = {}): Element => ({ id: 'e1', type: 'photo', box: { x: 60, y: 60, w: 60, h: 40 }, rotation: 0, photoId: 'x', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', ...over }) as Element
  function touchSetup(el: Element) {
    let api!: ReturnType<typeof useBook>
    function Probe() { api = useBook(); return null }
    const book: Book = { ...newBook('T', 'A'), pages: [page('p1', [el]), page('p2'), page('p3'), page('p4')] }
    const r = render(
      <TouchProvider><ArrangementContext.Provider value={{ size: 'small', sideways: false }}>
        <BookProvider initial={book} folderKey="k" save={async () => {}}><Probe /><Editor assets={fakeAssets()} scale={5} stickers={[]} initialPage={0} /></BookProvider>
      </ArrangementContext.Provider></TouchProvider>)
    const root = () => r.container.querySelector<HTMLElement>('[data-id="e1"]')!
    const press = (n: HTMLElement, type: string, moves: [number, number][]) => {
      const at = ([x, y]: [number, number]) => ({ clientX: x, clientY: y, pointerId: 1, isPrimary: true, button: 0, pointerType: type })
      fireEvent.pointerDown(n, at(moves[0])); for (const m of moves.slice(1)) fireEvent.pointerMove(n, at(m)); fireEvent.pointerUp(n, at(moves.at(-1)!))
    }
    press(root(), 'touch', [[1, 1]])
    const handle = (name: string) => r.container.querySelector<HTMLElement>(`[data-handle="${name}"]`)!
    const now = () => api.book.pages[0].elements[0] as Extract<Element, { type: 'photo' }>
    /** Turns it by a drag of the rotate handle to `deg` as seen from its middle (0 is straight up). */
    const turnTo = (deg: number, type = 'touch') => {
      root().getBoundingClientRect = () => ({ left: 100, top: 100, width: 100, height: 100, right: 200, bottom: 200, x: 100, y: 100, toJSON() {} })
      const a = (deg * Math.PI) / 180
      press(handle('rotate'), type, [[150, 50], [150 + 80 * Math.sin(a), 150 - 80 * Math.cos(a)]])
    }
    return { ...r, root, press, handle, now, turnTo }
  }

  it('handles are 44 px to the touch and 16 px to the eye; by mouse as they were', () => {
    const t = touchSetup(photo())
    for (const h of ['nw', 'ne', 'sw', 'se', 'rotate']) {
      expect([t.handle(h).style.width, t.handle(h).style.height]).toEqual(['44px', '44px'])
      expect((t.handle(h).firstElementChild as HTMLElement).style.width).toBe('16px')
    }
    act(() => { window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse' })) })
    expect(t.handle('nw').style.width).toBe('10px')
    expect(t.handle('rotate').style.width).toBe('14px')
  })
  it('leave the middle of a small thing free', () => {
    const t = touchSetup(photo({ box: { x: 60, y: 60, w: 4, h: 4 } })) // 20 px
    expect([t.handle('nw').style.left, t.handle('nw').style.top]).toEqual(['-44px', '-44px'])
    expect([t.handle('se').style.right, t.handle('se').style.bottom]).toEqual(['-44px', '-44px'])
  })
  it('a corner keeps the shape unless Keep shape is off; Shift does it for a mouse', () => {
    const t = touchSetup(photo())
    const ratio = () => t.now().box.w / t.now().box.h
    t.press(t.handle('se'), 'touch', [[0, 0], [100, 10]])
    expect(t.now().box.w).toBeGreaterThan(60); expect(ratio()).toBeCloseTo(1.5, 3)
    fireEvent.click(t.getByRole('button', { name: 'Keep shape' }))
    expect(t.getByRole('button', { name: 'Keep shape' }).getAttribute('aria-pressed')).toBe('false')
    t.press(t.handle('se'), 'touch', [[0, 0], [100, 0]])
    expect(ratio()).not.toBeCloseTo(1.5, 1)
  })
  it('a handle answers to a small pull, so that a slight tilt can be put right', () => {
    const t = touchSetup(photo())
    t.press(t.handle('se'), 'touch', [[0, 0], [5, 0]])
    expect(t.now().box.w).toBeGreaterThan(60)
  })
  it('text is always resized freely', () => {
    const t = touchSetup({ id: 'e1', type: 'text', box: { x: 60, y: 60, w: 60, h: 20 }, rotation: 0, text: 'Hi', font: 'kalam', sizePt: 14, color: '#000000', align: 'left' })
    expect(t.queryByRole('button', { name: 'Keep shape' })).toBeNull()
    t.press(t.handle('se'), 'touch', [[0, 0], [100, 0]])
    expect(t.now().box).toMatchObject({ w: 80, h: 20 })
  })
  it('turning settles near the quarters, not by mouse', () => {
    const t = touchSetup(photo())
    t.turnTo(88); expect(t.now().rotation).toBe(90)
    t.turnTo(85); expect(t.now().rotation).toBe(85)
    t.turnTo(88, 'mouse'); expect(t.now().rotation).toBe(88)
  })
  it('at the top of the page the rotate handle is under it, and turns it the same way', () => {
    const t = touchSetup(photo({ box: { x: 60, y: 0, w: 60, h: 40 } }))
    expect(t.handle('rotate').style.bottom).toBe('-66px')
    expect(t.handle('rotate').style.top).toBe('')
    t.turnTo(180 + 30)
    expect(t.now().rotation).toBe(30)
  })
})
