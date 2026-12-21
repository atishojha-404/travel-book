// @vitest-environment happy-dom
// Writing prompts in the editor: the Write menu, More prompts…, the answer opening for typing, and finishing it.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(cleanup)

const assets: AssetSource = { photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
const pg = (id: string, day?: number, elements: Element[] = [], kind: Page['kind'] = 'content'): Page =>
  ({ id, kind, background: 'lined', elements, ...(day !== undefined ? { day } : {}) })
const txt = (id: string, text: string, role: 'prompt' | 'prompt-answer', block: string): Element =>
  ({ id, type: 'text', box: { x: 10, y: 10, w: 100, h: 10 }, rotation: 0, text, font: 'kalam', sizePt: 14, color: '#000', align: 'left', role, block })

function setup(pages?: Page[]) {
  const book: Book = { ...newBook('Nepal', 'Atish'), pages: pages ?? [pg('cover', undefined, [], 'cover'), pg('a', 1), pg('b', 1), pg('c', 2), pg('d', 2), pg('e', 2), pg('f', 2), pg('back', undefined, [], 'back')] }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} />
    </BookProvider>,
  )
  const write = () => screen.getByRole('button', { name: 'Write' }) as HTMLButtonElement
  const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next spread' }))
  const menu = () => within(screen.getByRole('menu')).getAllByRole('menuitem').map((m) => m.textContent)
  const answers = () => api.book.pages.flatMap((p) => p.elements.filter((e) => e.type === 'text' && e.role === 'prompt-answer'))
  const undoSteps = () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n }
  return { ...r, api: () => api, write, next, menu, answers, undoSteps }
}
const choose = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }))

describe('the Write menu', () => {
  it('is disabled with the title on the cover spread', () => {
    const s = setup()
    expect(s.write().disabled).toBe(true)
    expect(s.write().title).toBe("Go to a day's pages to write about it")
  })
  it('lists the 6 prompts for the target day and More prompts…', () => {
    const s = setup()
    s.next()
    expect(s.write().disabled).toBe(false)
    fireEvent.click(s.write())
    expect(s.menu()).toEqual(['Getting there', 'Best thing we ate', 'What went wrong', 'The moment we laughed most', "Something we didn't expect", 'Overheard today', 'More prompts…'])
  })
  it('choosing a prompt adds the writing page and opens the answer for typing', () => {
    const s = setup()
    s.next()
    fireEvent.click(s.write())
    choose('Best thing we ate')
    expect(s.answers()).toHaveLength(1)
    const box = screen.getByPlaceholderText('Start writing…') as HTMLTextAreaElement
    expect(document.activeElement).toBe(box)
    expect(screen.getByTestId('spread').textContent).toContain('Best thing we ate')
  })
  it('typing and blurring keeps the text; blurring empty removes the block', () => {
    const s = setup()
    s.next()
    fireEvent.click(s.write()); choose('Best thing we ate')
    fireEvent.change(screen.getByPlaceholderText('Start writing…'), { target: { value: 'Momos by the lake' } })
    fireEvent.blur(screen.getByPlaceholderText('Start writing…'))
    expect(s.answers().map((a) => (a as { text: string }).text)).toEqual(['Momos by the lake'])
    expect(screen.queryByPlaceholderText('Start writing…')).toBeNull()

    cleanup()
    const t = setup()
    t.next()
    const before = t.api().book.pages.length
    fireEvent.click(t.write()); choose('Best thing we ate')
    fireEvent.blur(screen.getByPlaceholderText('Start writing…'))
    expect(t.answers()).toHaveLength(0)
    expect(t.api().book.pages.length).toBe(before)
  })
  it('adding and finishing are two undo steps', () => {
    const s = setup()
    s.next()
    fireEvent.click(s.write()); choose('Best thing we ate')
    fireEvent.change(screen.getByPlaceholderText('Start writing…'), { target: { value: 'Momos' } })
    fireEvent.blur(screen.getByPlaceholderText('Start writing…'))
    expect(s.undoSteps()).toBe(2)
  })
  it('More prompts… lists all prompts and choosing one adds it', () => {
    const s = setup()
    s.next()
    fireEvent.click(s.write()); choose('More prompts…')
    const dlg = within(screen.getByRole('dialog', { name: 'More prompts' }))
    expect(dlg.getAllByRole('button').map((b) => b.textContent)).toHaveLength(17) // Getting there + 15 general + Cancel
    expect(dlg.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    fireEvent.click(dlg.getByRole('button', { name: 'If we came back, we would…' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(s.api().book.pages.some((p) => p.elements.some((e) => e.type === 'text' && e.role === 'prompt' && e.text === 'If we came back, we would…'))).toBe(true)
    expect(screen.getByPlaceholderText('Start writing…')).toBeTruthy()
  })
  it("on a writing page, Write lists that page's day", () => {
    const s = setup([pg('cover', undefined, [], 'cover'), pg('a', 1), pg('b', 1), pg('c', 2), pg('w', 2, [txt('p', 'Best thing we ate', 'prompt', 'k'), txt('x', 'Dal', 'prompt-answer', 'k')]), pg('back', undefined, [], 'back')])
    s.next(); s.next()
    fireEvent.click(s.write())
    const m = s.menu()
    expect(m).toContain('Heading home')
    expect(m).not.toContain('Getting there')
    expect(m).not.toContain('Best thing we ate')
  })
})
