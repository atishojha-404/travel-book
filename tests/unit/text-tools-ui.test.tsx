// @vitest-environment happy-dom
// Bold, italic and even edges of a text box in the editor: how it is drawn, the panel and the phone's drawer, and the keys.
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type Element, type FontId, type Page } from '../../src/core/model'
import { OUTLINE_EM } from '../../src/core/textLook'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import { Editor } from '../../src/ui/Editor/Editor'
import { TextEl, textCss } from '../../src/ui/render/TextEl'
import { BookProvider, useBook } from '../../src/ui/useBook'

type Text = Extract<Element, { type: 'text' }>
beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const LAPTOP: Arrangement = { size: 'wide', sideways: true }, PHONE: Arrangement = { size: 'small', sideways: false }
const txt = (extra: Partial<Text> = {}): Text => ({ id: 't', type: 'text', text: 'We walked all day', font: 'caveat', sizePt: 20, color: '#335577', align: 'left', rotation: 0, box: { x: 30, y: 30, w: 80, h: 20 }, ...extra })
const photo: Element = { id: 'f', type: 'photo', photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: 'Hi', rotation: 0, box: { x: 30, y: 80, w: 50, h: 60 } }
const stamp: Element = { id: 's', type: 'stamp', lines: ['GOA'], color: '#335577', rotation: 0, box: { x: 90, y: 80, w: 30, h: 16 } }
const qr: Element = { id: 'q', type: 'qr', url: 'https://example.org/a', caption: 'Scan', rotation: 0, box: { x: 90, y: 110, w: 30, h: 35 } } as Element
const card: Element = { id: 'c', type: 'piece', kind: 'postcard', color: '#335577', fields: { message: 'Hello' }, rotation: 0, box: { x: 10, y: 150, w: 80, h: 50 } } as Element

const pg = (id: string, elements: Element[] = [], kind: Page['kind'] = 'content'): Page => ({ id, kind, background: 'lined', elements })

function setup(els: Element[] = [txt()], at = LAPTOP, more: Partial<Book> = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const book = { ...newBook('T', 'A'), photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: null }], ...more,
    pages: [pg('p1', [], 'cover'), pg('p2'), pg('p3', els), pg('p4'), pg('p5'), pg('p6'), pg('p7'), pg('p8', [], 'back')] }
  const r = render(
    <ArrangementContext.Provider value={at}><BookProvider initial={book} folderKey="k" save={async () => {}}><Probe />
      <Editor assets={{ photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'u', relPath: '' }) }} scale={5} stickers={[]} initialSpread={1} initialPage={2} />
    </BookProvider></ArrangementContext.Provider>)
  const el = (id = 't') => r.container.querySelector<HTMLElement>(`[data-testid="el"][data-id="${id}"]`)!
  const click = (id = 't', extra = {}) => { const p = { button: 0, pointerId: 1, clientX: 100, clientY: 100, ...extra }; fireEvent.pointerDown(el(id), p); fireEvent.pointerUp(el(id), p) }
  const now = (id = 't') => api.book.pages[2].elements.find((e) => e.id === id) as Text
  const undoSteps = () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n }
  return { api: () => api, el, click, now, undoSteps }
}
/** Presses a key; whether the browser's own action for it was prevented. */
function key(at: globalThis.Element | Window, k: string, init: KeyboardEventInit = { ctrlKey: true }): boolean {
  const e = createEvent.keyDown(at as globalThis.Element, { key: k, code: `Key${k.toUpperCase()}`, bubbles: true, cancelable: true, ...init })
  fireEvent(at as globalThis.Element, e)
  return e.defaultPrevented
}
const typeIn = (t: HTMLElement, value: string) => fireEvent.change(t, { target: { value } })
const style = () => screen.getByRole('group', { name: 'Style' })
const button = (name: string) => within(style()).getByRole('button', { name }) as HTMLButtonElement
const align = () => screen.getByRole('combobox', { name: 'Align' }) as HTMLSelectElement
const box = (id: string, name: string) => document.querySelector<HTMLTextAreaElement>(`[data-id="${id}"] textarea[aria-label="${name}"]`)
const open = (id: string, w: ReturnType<typeof setup>) => { w.click(id); fireEvent.doubleClick(w.el(id)) }
const agent = (ua: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)

describe('how it is drawn', () => {
  const PLAIN = ['fontFamily', 'fontSize', 'color', 'textAlign', 'lineHeight', 'whiteSpace', 'overflowWrap']
  /** Letters as wide as in print, where a browser would round them to whole pixels. */
  const EXACT = { textRendering: 'geometricPrecision' }
  it('a plain text has what it had', () => {
    expect(Object.keys(textCss(txt(), 2))).toEqual(PLAIN)
    expect(Object.keys(textCss({ font: 'caveat', sizePt: 1, color: '#000000', align: 'center' }, 2))).toEqual(PLAIN)
  })
  it.each<[FontId, object]>([
    ...(['caveat', 'nunito', 'playfair', 'kalam'] as FontId[]).map((f): [FontId, object] => [f, { fontWeight: 700, fontSynthesis: 'weight' }]),
    ...(['patrick-hand', 'shadows', 'special-elite'] as FontId[]).map((f): [FontId, object] => [f, { fontWeight: 400, WebkitTextStroke: `${OUTLINE_EM}em #335577` }]),
    ['amatic', {}],
  ])('bold in %s', (font, more) => {
    expect(textCss(txt({ font, bold: true }), 2)).toEqual({ ...textCss(txt({ font }), 2), ...EXACT, ...more })
  })
  it('italic is slanted by the browser, which the app has turned off elsewhere', () => {
    expect(textCss(txt({ italic: true }), 2)).toEqual({ ...textCss(txt(), 2), ...EXACT, fontStyle: 'italic', fontSynthesis: 'style' })
    // Letters only the device has, where it has no bold for them, are thickened in print by the canvas, so here too. Outlined ones are not.
    expect(textCss(txt({ font: 'nunito', bold: true, italic: true }), 2)).toMatchObject({ fontWeight: 700, fontSynthesis: 'weight style' })
    expect(textCss(txt({ font: 'nunito', bold: true }), 2)).toMatchObject({ fontSynthesis: 'weight' })
    for (const font of ['shadows', 'amatic'] as const) expect(textCss(txt({ font, bold: true }), 2)).not.toHaveProperty('fontSynthesis')
  })
  it('even edges, but not for letters each browser stretches in its own way', () => {
    expect(textCss(txt({ justify: true }), 2)).toMatchObject({ textAlign: 'justify', textJustify: 'inter-word' })
    expect(textCss(txt({ justify: true, text: '旅 の 本' }), 2)).toEqual({ ...textCss(txt(), 2), ...EXACT })
  })
  it('on the page', () => {
    render(<TextEl el={txt({ bold: true, italic: true, justify: true })} scale={2} />)
    const s = screen.getByTestId('text').style
    expect([s.fontWeight, s.fontStyle, s.textAlign]).toEqual(['700', 'italic', 'justify'])
  })
})

describe('the panel', () => {
  it('has Bold and Italic, each on and off in one step', () => {
    const w = setup(); w.click()
    expect(['Bold', 'Italic'].map((n) => button(n).getAttribute('aria-pressed'))).toEqual(['false', 'false'])
    fireEvent.click(button('Bold'))
    expect(w.now().bold).toBe(true); expect(button('Bold').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(button('Italic'))
    expect(w.now()).toEqual(txt({ bold: true, italic: true }))
    fireEvent.click(button('Bold')); fireEvent.click(button('Italic'))
    expect(w.now()).toEqual(txt())
    expect(w.undoSteps()).toBe(4)
  })
  it('Amatic SC is always bold, and says so', () => {
    const w = setup([txt({ font: 'amatic', bold: true })]); w.click()
    expect(button('Bold').disabled).toBe(true)
    expect(button('Bold').getAttribute('aria-pressed')).toBe('false')
    expect(document.getElementById(button('Bold').getAttribute('aria-describedby')!)!.textContent).toBe('Amatic SC is always bold')
    expect(button('Italic').disabled).toBe(false)
    fireEvent.change(screen.getByRole('combobox', { name: 'Font' }), { target: { value: 'caveat' } })
    expect(button('Bold').disabled).toBe(false); expect(button('Bold').getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByText('Amatic SC is always bold')).toBeNull()
  })
  it('Even edges is the fourth choice of Align, and goes when another is chosen', () => {
    const w = setup([txt({ align: 'right' })]); w.click()
    expect(Array.from(align().options).map((o) => o.textContent)).toEqual(['Left', 'Centre', 'Right', 'Even edges'])
    fireEvent.change(align(), { target: { value: 'justify' } })
    expect(w.now()).toEqual(txt({ justify: true })); expect(align().value).toBe('justify')
    fireEvent.change(align(), { target: { value: 'left' } })
    expect(w.now()).toEqual(txt()); expect(align().value).toBe('left')
    expect(w.undoSteps()).toBe(2)
  })
  it('only texts have it', () => {
    const w = setup([txt(), stamp]); w.click('s')
    expect(screen.queryByRole('group', { name: 'Style' })).toBeNull()
  })
  it('a phone has it in the Look drawer', () => {
    const w = setup([txt()], PHONE); w.click()
    fireEvent.click(screen.getByRole('button', { name: 'Look' }))
    fireEvent.click(button('Bold')); fireEvent.click(button('Italic'))
    fireEvent.change(align(), { target: { value: 'justify' } })
    expect(w.now()).toEqual(txt({ bold: true, italic: true, justify: true }))
    expect(w.undoSteps()).toBe(3)
  })
})

describe('the keys', () => {
  it('with one text selected, Ctrl or Cmd + B and I, on and off', () => {
    const w = setup(); w.click()
    expect(key(w.el(), 'b')).toBe(true); expect(w.now().bold).toBe(true)
    expect(key(w.el(), 'i')).toBe(true); expect(w.now().italic).toBe(true)
    key(w.el(), 'b'); expect('bold' in w.now()).toBe(false)
    expect(w.undoSteps()).toBe(3)
  })
  it('held down it is one press', () => {
    const w = setup(); w.click()
    key(w.el(), 'b'); expect(key(w.el(), 'b', { ctrlKey: true, repeat: true })).toBe(true)
    expect(w.now().bold).toBe(true); expect(w.undoSteps()).toBe(1)
  })
  it('not with Shift or Alt, nor by itself', () => {
    const w = setup(); w.click()
    for (const more of [{ ctrlKey: true, shiftKey: true }, { ctrlKey: true, altKey: true }, {}]) expect(key(w.el(), 'b', more)).toBe(false)
    expect(w.now()).toEqual(txt())
  })
  it('on a Mac only Cmd', () => {
    agent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605')
    const w = setup(); w.click()
    expect(key(w.el(), 'b')).toBe(false); expect(w.now()).toEqual(txt())
    expect(key(w.el(), 'b', { metaKey: true })).toBe(true); expect(w.now().bold).toBe(true)
  })
  it('while typing on the page: the words typed so far stay, and the box shows it', () => {
    const w = setup(); open('t', w)
    const t = box('t', 'Text')!
    typeIn(t, 'We walked all day and')
    expect(key(t, 'b')).toBe(true); expect(key(t, 'i')).toBe(true)
    expect(box('t', 'Text')).toBe(t)
    expect(t.value).toBe('We walked all day and')
    expect([t.style.fontWeight, t.style.fontStyle]).toEqual(['700', 'italic'])
    typeIn(t, 'We walked all day and night')
    fireEvent.blur(t)
    expect(w.now()).toEqual(txt({ text: 'We walked all day and night', bold: true, italic: true }))
    expect(w.undoSteps()).toBe(3)
  })
  it('the box typed in has even edges by what is in it now', () => {
    const w = setup([txt({ justify: true })]); open('t', w)
    const t = box('t', 'Text')!
    expect(t.style.textAlign).toBe('justify')
    typeIn(t, '旅 の 本'); expect(t.style.textAlign).toBe('left')
  })
  it('in the panel, in the Text field and the others', () => {
    const w = setup(); w.click()
    const t = screen.getByRole('textbox', { name: 'Text' }) as HTMLTextAreaElement
    fireEvent.focus(t); typeIn(t, 'New words')
    expect(key(t, 'b')).toBe(true)
    expect(t.value).toBe('New words'); expect(w.now()).toEqual(txt({ bold: true }))
    fireEvent.blur(t); expect(w.now()).toEqual(txt({ text: 'New words', bold: true }))
    expect(key(screen.getByRole('combobox', { name: 'Font' }), 'i')).toBe(true); expect(w.now().italic).toBe(true)
    expect(w.undoSteps()).toBe(3)
  })
  it("in the phone's drawer", () => {
    const w = setup([txt()], PHONE); w.click()
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    const t = screen.getByRole('textbox', { name: 'Text' }) as HTMLTextAreaElement
    fireEvent.focus(t); typeIn(t, 'New'); key(t, 'b'); typeIn(t, 'New words'); fireEvent.blur(t)
    expect(w.now()).toEqual(txt({ text: 'New words', bold: true })); expect(t.value).toBe('New words')
    expect(w.undoSteps()).toBe(3)
  })
  it('Amatic SC says why nothing happens', () => {
    const w = setup([txt({ font: 'amatic' })]); w.click()
    expect(key(w.el(), 'b')).toBe(true); expect('bold' in w.now()).toBe(false)
    expect(screen.getByTestId('editor-said').textContent).toBe('Amatic SC is always bold')
    key(w.el(), 'i'); expect(w.now().italic).toBe(true)
  })
  it('not in a caption, with several selected, with nothing selected or in a field elsewhere', () => {
    const w = setup([txt(), photo, stamp])
    expect(key(document.body, 'b')).toBe(false)
    open('f', w); expect(key(box('f', 'Caption')!, 'b')).toBe(false)
    fireEvent.blur(box('f', 'Caption')!)
    w.click(); w.click('s', { shiftKey: true }); expect(key(w.el(), 'b')).toBe(false)
    w.click('t'); const other = document.body.appendChild(document.createElement('input'))
    expect(key(other, 'b')).toBe(false); other.remove()
    expect(w.now()).toEqual(txt()); expect(w.undoSteps()).toBe(0)
  })
})

describe("the book's language, for the browser's spelling help", () => {
  it("is on the fields for the book's words only", () => {
    const w = setup([txt(), photo, stamp, qr, card], LAPTOP, { lang: 'fr' })
    const lang = (name: string) => screen.getAllByLabelText(name).map((e) => e.getAttribute('lang'))
    w.click(); expect(lang('Text')).toEqual(['fr']); expect(lang('Size (pt)')).toEqual([null])
    open('t', w); expect(box('t', 'Text')!.lang).toBe('fr'); fireEvent.blur(box('t', 'Text')!)
    w.click('f'); expect(lang('Caption')).toEqual(['fr'])
    open('f', w); expect(box('f', 'Caption')!.lang).toBe('fr'); fireEvent.blur(box('f', 'Caption')!)
    w.click('s'); expect(lang('Stamp lines (one per line)')).toEqual(['fr'])
    w.click('q'); expect(lang('Caption')).toEqual(['fr']); expect(lang('Link')).toEqual([null])
    w.click('c'); expect(lang('Message')).toEqual(['fr'])
    expect(document.querySelector('[spellcheck="false"]')).toBeNull()
  })
})
