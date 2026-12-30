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

function setup(pages?: Page[], initialSelection: { pageId: string; elId: string | null } | null = null) {
  const book: Book = { ...newBook('Nepal', 'Anita'), pages: pages ?? [pg('cover', undefined, [], 'cover'), pg('a', 1), pg('b', 1), pg('c', 2), pg('d', 2), pg('e', 2), pg('f', 2), pg('back', undefined, [], 'back')] }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} initialSelection={initialSelection} />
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
  it('has no prompts on the cover spread, and says why', () => {
    const s = setup()
    expect(s.write().disabled).toBe(false)
    fireEvent.click(s.write())
    expect(s.menu()).toEqual(['Paste in a diary…'])
    expect(screen.getByRole('menu').textContent).toContain("Go to a day's pages to write about it")
  })
  it('lists the 6 prompts for the target day, More prompts… and Paste in a diary…', () => {
    const s = setup()
    s.next()
    expect(s.write().disabled).toBe(false)
    fireEvent.click(s.write())
    expect(s.menu()).toEqual(['Getting there', 'Best thing we ate', 'What went wrong', 'The moment we laughed most', "Something we didn't expect", 'Overheard today', 'More prompts…', 'Paste in a diary…'])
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

const textOf = (e: Element) => (e as { text: string }).text
const box = () => screen.getByPlaceholderText('Start writing…') as HTMLTextAreaElement
const longText = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ')
/** cover, day 1, day 2 and a writing page for day 2 holding two blocks, back. */
const twoBlocks = () => [pg('cover', undefined, [], 'cover'), pg('a', 1), pg('c', 2),
  pg('w', 2, [txt('p1', 'Best thing we ate', 'prompt', 'k1'), txt('x1', 'Dal', 'prompt-answer', 'k1'),
    { ...txt('p2', 'Who we met', 'prompt', 'k2'), box: { x: 10, y: 30, w: 100, h: 10 } }, { ...txt('x2', 'A monk', 'prompt-answer', 'k2'), box: { x: 10, y: 40, w: 100, h: 10 } }]),
  pg('back', undefined, [], 'back')]
const inspectorTitle = () => within(screen.getByRole('complementary', { name: 'Inspector' })).getAllByRole('heading')[0].textContent
const inspectorText = () => within(screen.getByRole('complementary', { name: 'Inspector' })).getByRole('textbox', { name: 'Text' }) as HTMLTextAreaElement

describe('Escape in a new answer', () => {
  it('keeps what was typed, as one undo step', () => {
    const s = setup()
    s.next()
    fireEvent.click(s.write()); choose('Best thing we ate')
    fireEvent.change(box(), { target: { value: 'Momos by the lake' } })
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(s.answers().map(textOf)).toEqual(['Momos by the lake'])
    expect(screen.queryByPlaceholderText('Start writing…')).toBeNull()
    expect(s.undoSteps()).toBe(2)
  })
  it('with nothing typed removes the block', () => {
    const s = setup()
    s.next()
    const before = s.api().book.pages.length
    fireEvent.click(s.write()); choose('Best thing we ate')
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(s.answers()).toHaveLength(0)
    expect(s.api().book.pages.length).toBe(before)
  })
  it('on other text still cancels the edit', () => {
    const plain: Element = { id: 't', type: 'text', box: { x: 10, y: 10, w: 100, h: 10 }, rotation: 0, text: 'Hello', font: 'kalam', sizePt: 14, color: '#000', align: 'left' }
    const s = setup([pg('cover', undefined, [], 'cover'), pg('a', 1, [plain]), pg('back', undefined, [], 'back')])
    s.next()
    const el = screen.getAllByTestId('el').find((e) => e.dataset.id === 't')!
    fireEvent.doubleClick(el)
    const area = within(el).getByRole('textbox', { name: 'Text' })
    fireEvent.change(area, { target: { value: 'Changed' } })
    fireEvent.keyDown(area, { key: 'Escape' })
    expect(textOf(s.api().book.pages[1].elements[0])).toBe('Hello')
  })
  it('the answer box scrolls, so earlier lines of a long answer stay reachable', () => {
    const s = setup()
    s.next()
    fireEvent.click(s.write()); choose('Best thing we ate')
    expect(box().style.overflowY).toBe('auto')
  })
})

describe('editing an answer in the Inspector', () => {
  it('restacks the page as one undo step', () => {
    const s = setup(twoBlocks(), { pageId: 'w', elId: 'x1' })
    fireEvent.change(inspectorText(), { target: { value: 'Dal bhat twice a day' } })
    fireEvent.blur(inspectorText())
    const a = s.api().book.pages.find((p) => p.id === 'w')!.elements.find((e) => e.id === 'x1')!
    expect(textOf(a)).toBe('Dal bhat twice a day')
    expect(a.box.x).not.toBe(10) // moved to the safe area's edge by the restack
    expect(s.undoSteps()).toBe(1)
  })
  it('clearing it removes the block and the selection', () => {
    const s = setup(twoBlocks(), { pageId: 'w', elId: 'x1' })
    fireEvent.change(inspectorText(), { target: { value: '  ' } })
    fireEvent.blur(inspectorText())
    const ids = s.api().book.pages.flatMap((p) => p.elements.map((e) => e.id))
    expect(ids).not.toContain('x1')
    expect(ids).not.toContain('p1')
    expect(inspectorTitle()).toBe('Nothing selected')
  })
  it('an answer moved to the next writing page stays selected there', () => {
    const s = setup(twoBlocks(), { pageId: 'w', elId: 'x2' })
    fireEvent.change(inspectorText(), { target: { value: longText(1500) } })
    fireEvent.blur(inspectorText())
    const now = s.api().book.pages.find((p) => p.elements.some((e) => e.id === 'x2'))!
    expect(now.id).not.toBe('w')
    expect(inspectorTitle()).toBe('Text')
  })
})

describe('More prompts…', () => {
  it('is disabled with a reason when every prompt for the day is used', () => {
    const all = ['Heading home', 'Best thing we ate', 'What went wrong', 'The moment we laughed most', "Something we didn't expect", 'Overheard today',
      'The view I want to remember', 'Who we met', 'What it smelled and sounded like', "Today's small win", 'Where we got lost',
      'Best moment of the day', 'Something we found or bought', 'How we got around', 'The weather today', 'If we came back, we would…']
    const els = all.flatMap((p, i) => [txt(`p${i}`, p, 'prompt', `k${i}`), txt(`x${i}`, 'yes', 'prompt-answer', `k${i}`)])
    const s = setup([pg('cover', undefined, [], 'cover'), pg('a', 1), pg('c', 2), pg('w', 2, els), pg('back', undefined, [], 'back')])
    s.next() // pages a and c: Write acts on day 2
    fireEvent.click(s.write())
    const more = screen.getByRole('menuitem', { name: 'More prompts…' })
    expect(more.getAttribute('aria-disabled')).toBe('true')
    expect(more.textContent).toContain('Every prompt is used for this day')
    fireEvent.click(more)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('Cancel puts focus back on the Write button', () => {
    const s = setup()
    s.next()
    fireEvent.click(s.write()); choose('More prompts…')
    fireEvent.click(within(screen.getByRole('dialog', { name: 'More prompts' })).getByRole('button', { name: 'Cancel' }))
    expect(document.activeElement).toBe(s.write())
  })
})

describe('pressing elsewhere after editing an answer', () => {
  const hello: Element = { id: 't', type: 'text', box: { x: 10, y: 150, w: 50, h: 10 }, rotation: 0, text: 'Hello', font: 'kalam', sizePt: 14, color: '#000', align: 'left' }
  // cover, day 2, and day 2's writing page (with Hello on it) on the second spread, back.
  const pages = () => twoBlocks().filter((p) => p.id !== 'a').map((p) => (p.id === 'w' ? { ...p, elements: [...p.elements, hello] } : p))
  const elById = (id: string) => screen.getAllByTestId('el').find((e) => e.dataset.id === id)!
  const press = (el: HTMLElement) => fireEvent.pointerDown(el, { button: 0, pointerId: 1 })

  it('in place: the element pressed stays selected, and Delete removes it, not the answer', () => {
    const s = setup(pages())
    s.next()
    press(elById('x1'))
    fireEvent.doubleClick(elById('x1'))
    const area = within(elById('x1')).getByRole('textbox', { name: 'Text' })
    fireEvent.change(area, { target: { value: 'Dal bhat twice a day' } })
    press(elById('t')) // selects Hello, then focusing it blurs the answer's textarea
    expect(inspectorText().value).toBe('Hello')
    fireEvent.keyDown(elById('t'), { key: 'Delete' })
    const ids = s.api().book.pages.flatMap((p) => p.elements.map((e) => e.id))
    expect(ids).not.toContain('t')
    expect(ids).toContain('x1')
    expect(textOf(s.api().book.pages.flatMap((p) => p.elements).find((e) => e.id === 'x1')!)).toBe('Dal bhat twice a day')
  })
  it('in the Inspector: the element pressed stays selected', () => {
    const s = setup(pages())
    s.next()
    press(elById('x1'))
    inspectorText().focus()
    fireEvent.change(inspectorText(), { target: { value: 'Dal bhat twice a day' } })
    press(elById('t'))
    expect(inspectorText().value).toBe('Hello')
    expect(textOf(s.api().book.pages.flatMap((p) => p.elements).find((e) => e.id === 'x1')!)).toBe('Dal bhat twice a day')
  })
  it('pressing the page clears the selection, and finishing the answer does not bring it back', () => {
    const s = setup(pages())
    s.next()
    press(elById('x1'))
    fireEvent.doubleClick(elById('x1'))
    const area = within(elById('x1')).getByRole('textbox', { name: 'Text' })
    fireEvent.change(area, { target: { value: 'Dal bhat' } })
    press(screen.getAllByTestId('page').find((p) => p.dataset.pageId === 'w')!)
    fireEvent.blur(area) // a press on the page takes focus off the textarea after the page has handled it
    expect(inspectorTitle()).toBe('Nothing selected')
  })
})
