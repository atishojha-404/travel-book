// @vitest-environment happy-dom
// QR codes in the editor: the Add QR code form, the Inspector's Link and Caption fields, and the square-keeping resize rule.
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type Page, type QrEl } from '../../src/core/model'
import { QR_LINK_MESSAGE, newQrEl, qrPatch, qrResizeBox } from '../../src/core/qrCode'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(cleanup)

const assets: AssetSource = { photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
const pg = (id: string): Page => ({ id, kind: 'content', background: 'lined', elements: [] })
const LINK = 'https://youtu.be/x'

function setup() {
  const book: Book = { ...newBook('Annapurna', 'Atish'), pages: [pg('p1'), pg('p2'), pg('p3'), pg('p4')] }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} />
    </BookProvider>,
  )
  const codes = () => api.book.pages[0].elements.filter((e): e is QrEl => e.type === 'qr')
  const undoSteps = () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n }
  const openForm = () => { fireEvent.click(r.getByRole('button', { name: 'Add QR code' })); return within(r.getByRole('dialog', { name: 'Add QR code' })) }
  return { ...r, api: () => api, codes, undoSteps, openForm }
}

describe('the Add QR code form', () => {
  it('has Link, Caption (default text) and the privacy note', () => {
    const s = setup()
    const form = s.openForm()
    expect(form.getByRole('textbox', { name: 'Link' })).toBeTruthy()
    expect((form.getByRole('textbox', { name: 'Caption' }) as HTMLInputElement).value).toBe('Scan to watch')
    expect(form.getByText('Anyone holding the printed book can open this link.')).toBeTruthy()
  })
  it('keeps Add disabled and shows the message for a bad link', () => {
    const s = setup()
    const form = s.openForm()
    expect((form.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(form.getByRole('textbox', { name: 'Link' }), { target: { value: 'youtu.be/x' } })
    fireEvent.blur(form.getByRole('textbox', { name: 'Link' }))
    expect(form.getByText(QR_LINK_MESSAGE)).toBeTruthy()
    expect((form.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('refuses a 201-character link instead of cutting it, and ties the message to the field', () => {
    const s = setup()
    const form = s.openForm()
    const link = form.getByRole('textbox', { name: 'Link' }) as HTMLInputElement
    const long = 'https://example.com/' + 'a'.repeat(181)
    expect(long.length).toBe(201)
    fireEvent.change(link, { target: { value: long } })
    expect(link.value.length).toBe(201)
    expect(link.hasAttribute('maxlength')).toBe(false)
    fireEvent.blur(link)
    expect(form.getByText(QR_LINK_MESSAGE)).toBeTruthy()
    expect((form.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true)
    expect(link.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(link.getAttribute('aria-describedby')!)?.textContent).toBe(QR_LINK_MESSAGE)
  })
  it('shows the message only after blur or a paste, while Add stays disabled', () => {
    const s = setup()
    const form = s.openForm()
    const link = form.getByRole('textbox', { name: 'Link' })
    fireEvent.change(link, { target: { value: 'h' } })
    expect(form.queryByText(QR_LINK_MESSAGE)).toBeNull()
    expect((form.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.blur(link)
    expect(form.getByText(QR_LINK_MESSAGE)).toBeTruthy()
  })
  it('shows the message after a paste', () => {
    const s = setup()
    const form = s.openForm()
    const link = form.getByRole('textbox', { name: 'Link' })
    fireEvent.paste(link)
    fireEvent.change(link, { target: { value: 'youtu.be/x' } })
    expect(form.getByText(QR_LINK_MESSAGE)).toBeTruthy()
  })
  it('adds one centred 30 x 36 code in one undo step', () => {
    const s = setup()
    const form = s.openForm()
    fireEvent.change(form.getByRole('textbox', { name: 'Link' }), { target: { value: LINK } })
    fireEvent.click(form.getByRole('button', { name: 'Add' }))
    expect(s.queryByRole('dialog', { name: 'Add QR code' })).toBeNull()
    const [q] = s.codes()
    expect(s.codes()).toHaveLength(1)
    expect(q).toMatchObject({ url: LINK, caption: 'Scan to watch', rotation: 0 })
    expect(q.box.w).toBe(30)
    expect(q.box.h).toBe(36)
    expect(s.undoSteps()).toBe(1)
    expect(s.codes()).toHaveLength(0)
  })
  it('Escape and Cancel close the form without adding anything', () => {
    const s = setup()
    let form = s.openForm()
    fireEvent.change(form.getByRole('textbox', { name: 'Link' }), { target: { value: LINK } })
    fireEvent.keyDown(form.getByRole('textbox', { name: 'Link' }), { key: 'Escape' })
    expect(s.queryByRole('dialog', { name: 'Add QR code' })).toBeNull()
    form = s.openForm()
    fireEvent.change(form.getByRole('textbox', { name: 'Link' }), { target: { value: LINK } })
    fireEvent.click(form.getByRole('button', { name: 'Cancel' }))
    expect(s.queryByRole('dialog', { name: 'Add QR code' })).toBeNull()
    expect(s.codes()).toHaveLength(0)
    expect(s.api().canUndo).toBe(false)
  })
  it('two codes added with the same link get different ids and keep link and caption', () => {
    const s = setup()
    for (let i = 0; i < 2; i++) {
      const form = s.openForm()
      fireEvent.change(form.getByRole('textbox', { name: 'Link' }), { target: { value: LINK } })
      fireEvent.click(form.getByRole('button', { name: 'Add' }))
    }
    const [a, b] = s.codes()
    expect(a.id).not.toBe(b.id)
    expect([a.url, a.caption]).toEqual([b.url, b.caption])
  })
})

describe('the Inspector', () => {
  function withCode() {
    const s = setup()
    const form = s.openForm()
    fireEvent.change(form.getByRole('textbox', { name: 'Link' }), { target: { value: LINK } })
    fireEvent.click(form.getByRole('button', { name: 'Add' }))
    const inspector = () => within(s.getByRole('complementary', { name: 'Inspector' }))
    return { ...s, inspector }
  }
  it('removing the caption shrinks the box by 6 mm keeping the top-left; adding it back grows it', () => {
    const s = withCode()
    const before = s.codes()[0].box
    const cap = s.inspector().getByRole('textbox', { name: 'Caption' })
    fireEvent.change(cap, { target: { value: '' } })
    fireEvent.blur(cap)
    const after = s.codes()[0]
    expect(after.caption).toBeUndefined()
    expect(after.box).toEqual({ ...before, h: before.h - 6 })
    fireEvent.change(cap, { target: { value: 'Watch' } })
    fireEvent.blur(cap)
    expect(s.codes()[0].box).toEqual(before)
    expect(s.codes()[0].caption).toBe('Watch')
  })
  it('a bad link shows the message, is not saved, and the field reverts on blur', () => {
    const s = withCode()
    const link = s.inspector().getByRole('textbox', { name: 'Link' }) as HTMLInputElement
    fireEvent.focus(link)
    fireEvent.change(link, { target: { value: 'nope' } })
    expect(s.inspector().getByText(QR_LINK_MESSAGE)).toBeTruthy()
    fireEvent.blur(link)
    expect(s.codes()[0].url).toBe(LINK)
    expect(link.value).toBe(LINK)
    expect(s.inspector().queryByText(QR_LINK_MESSAGE)).toBeNull()
  })
  it('a 201-character link is not cut to 200 and is not saved; the field is tied to the message', () => {
    const s = withCode()
    const link = s.inspector().getByRole('textbox', { name: 'Link' }) as HTMLInputElement
    const long = 'https://example.com/' + 'a'.repeat(181)
    fireEvent.focus(link)
    fireEvent.change(link, { target: { value: long } })
    expect(link.value.length).toBe(201)
    expect(link.hasAttribute('maxlength')).toBe(false)
    expect(link.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(link.getAttribute('aria-describedby')!)?.textContent).toBe(QR_LINK_MESSAGE)
    fireEvent.blur(link)
    expect(s.codes()[0].url).toBe(LINK)
  })
  it('a bad link committed with Enter is still reverted when the field loses focus', () => {
    const s = withCode()
    const link = s.inspector().getByRole('textbox', { name: 'Link' }) as HTMLInputElement
    fireEvent.focus(link)
    fireEvent.change(link, { target: { value: 'nope' } })
    fireEvent.keyDown(link, { key: 'Enter' })
    expect(s.codes()[0].url).toBe(LINK)
    fireEvent.blur(link)
    expect(link.value).toBe(LINK)
    expect(s.inspector().queryByText(QR_LINK_MESSAGE)).toBeNull()
    expect(s.codes()[0].url).toBe(LINK)
  })
  it('names the code element "QR code element"', () => {
    const s = withCode()
    expect(s.getByRole('button', { name: 'QR code element' })).toBeTruthy()
  })
  it('a good link is saved on blur', () => {
    const s = withCode()
    const link = s.inspector().getByRole('textbox', { name: 'Link' })
    fireEvent.focus(link)
    fireEvent.change(link, { target: { value: 'https://example.com/a' } })
    fireEvent.blur(link)
    expect(s.codes()[0].url).toBe('https://example.com/a')
  })
})

describe('qrCode helpers', () => {
  const el = (caption?: string): QrEl => ({ id: 'q', type: 'qr', box: { x: 10, y: 20, w: 30, h: caption ? 36 : 30 }, rotation: 0, url: LINK, caption })
  it('qrResizeBox keeps the minimum width and the caption strip', () => {
    expect(qrResizeBox(el('Scan'), { x: 1, y: 2, w: 10, h: 10 })).toEqual({ x: 1, y: 2, w: 15, h: 21 })
    expect(qrResizeBox(el('Scan'), { x: 5, y: 6, w: 40, h: 20 })).toEqual({ x: 5, y: 6, w: 40, h: 46 })
    expect(qrResizeBox(el(), { x: 5, y: 6, w: 40, h: 20 })).toEqual({ x: 5, y: 6, w: 40, h: 40 })
  })
  it('qrPatch returns null for a bad link and re-heights for a caption change', () => {
    expect(qrPatch(el('Scan'), { url: 'youtu.be/x' })).toBeNull()
    expect(qrPatch(el('Scan'), { caption: '  ' })).toMatchObject({ caption: undefined, box: { x: 10, y: 20, w: 30, h: 30 } })
    expect(qrPatch(el('Scan'), { url: ' https://a.example/b ' })).toEqual({ url: 'https://a.example/b' })
  })
  it.each([8, 90])('qrPatch keeps the top-left corner on the page when a caption is added or removed at %i degrees', (deg) => {
    const corner = (b: { x: number; y: number; w: number; h: number }) => {
      const r = (deg * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r)
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2
      return { x: cx + (-b.w / 2) * c - (-b.h / 2) * sn, y: cy + (-b.w / 2) * sn + (-b.h / 2) * c }
    }
    for (const [from, caption] of [['Scan', ''], [undefined, 'Scan']] as const) {
      const q = { ...el(from), rotation: deg }
      const p = qrPatch(q, { caption })!
      const box = p.box!
      expect(box.h).toBe(from ? 30 : 36)
      expect(corner(box).x).toBeCloseTo(corner(q.box).x, 6)
      expect(corner(box).y).toBeCloseTo(corner(q.box).y, 6)
    }
  })
  it('newQrEl centres the box and uses the default width', () => {
    const q = newQrEl(LINK, 'Scan to watch', { x: 100, y: 100 })
    expect(q).toMatchObject({ type: 'qr', rotation: 0, url: LINK, caption: 'Scan to watch', box: { x: 85, y: 82, w: 30, h: 36 } })
    expect(newQrEl(LINK, '   ', { x: 100, y: 100 }).caption).toBeUndefined()
  })
})
