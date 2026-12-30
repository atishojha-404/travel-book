// @vitest-environment happy-dom
// Pasting in a diary: the Write menu's last item, the box, checking the parts, and adding them.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_DIARY_CHARS } from '../../src/core/pasteDiary'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { writtenAnswers } from '../../src/core/prompts'
import { LIMITS, fromJson, toJson } from '../../src/core/serialize'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { BookProvider, useBook } from '../../src/ui/useBook'

const realViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport')
afterEach(() => {
  cleanup()
  if (realViewport) Object.defineProperty(window, 'visualViewport', realViewport); else Reflect.deleteProperty(window, 'visualViewport')
})

const PHONE: Arrangement = { size: 'small', sideways: false }, LAPTOP: Arrangement = { size: 'wide', sideways: true }
const assets: AssetSource = { photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
const pg = (id: string, kind: Page['kind'], day?: number, elements: Element[] = []): Page =>
  ({ id, kind, background: 'plain', elements, ...(day !== undefined ? { day } : {}) })
const photo = (id: string): Element =>
  ({ id: `e-${id}`, type: 'photo', photoId: id, box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' }) as Element

/** Days 1, 2, 3 … on these days of November 2024, day 1 in Kathmandu. */
function bookOf(dates: number[], over: Partial<Book> = {}): Book {
  const pages = [pg('cover', 'cover'), ...dates.map((_, i) => pg(`d${i + 1}`, 'content', i + 1, [photo(`p${i}`)]))]
  while (pages.length % 4 !== 3) pages.push(pg(`n${pages.length}`, 'notes'))
  return {
    ...newBook('Nepal', 'Anita'), pages: [...pages, pg('back', 'back')], picks: dates.map((_, i) => `p${i}`),
    photos: dates.map((d, i) => ({ id: `p${i}`, relPath: `p${i}.jpg`, size: 1, takenAt: `2024-11-${String(d).padStart(2, '0')}T10:00:00`, ...(i ? {} : { place: 'Kathmandu' }) })),
    ...over,
  }
}
const THREE = '4 Nov: Kathmandu\nEggs and tea on the roof.\n\n5 Nov: Lukla\nA very short runway.\n\n7 Nov: Namche\nUphill all day.'

function setup(book = bookOf([4, 5, 7]), at: Arrangement = LAPTOP) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(
    <ArrangementContext.Provider value={at}>
      <BookProvider initial={book} folderKey="k" save={async () => {}}><Probe /><Editor assets={assets} scale={2} stickers={[]} /></BookProvider>
    </ArrangementContext.Provider>,
  )
  const write = () => screen.getByRole('button', { name: 'Write' }) as HTMLButtonElement
  const open = () => { fireEvent.click(write()); fireEvent.click(screen.getByRole('menuitem', { name: 'Paste in a diary…' })) }
  return {
    api: () => api, write, open,
    /** Opens the window and goes on to the check with these words. */
    check: (text: string) => { open(); type(text); press('Next') },
    undoSteps: () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n },
    answers: (day: number) => writtenAnswers(api.book, day),
  }
}
const dialog = () => screen.getByRole('dialog', { name: 'Paste in a diary' })
const inWindow = () => within(dialog())
const box = () => inWindow().getByRole('textbox', { name: 'Your diary' }) as HTMLTextAreaElement
const type = (value: string) => fireEvent.change(box(), { target: { value } })
const button = (name: string | RegExp) => inWindow().getByRole('button', { name }) as HTMLButtonElement
const press = (name: string | RegExp) => fireEvent.click(button(name))
const parts = () => inWindow().queryAllByRole('group').filter((g) => g.dataset.part)
const part = (n: number) => within(parts()[n])
const goes = (n: number) => part(n).getByRole('combobox', { name: 'Goes to' }) as HTMLSelectElement
const shownDay = (n: number) => Array.from(goes(n).options).find((o) => o.value === goes(n).value)!.textContent // happy-dom's selectedOptions lag behind
const send = (n: number, to: string) => fireEvent.change(goes(n), { target: { value: Array.from(goes(n).options).find((o) => o.textContent === to)!.value } })
const count = (text: string | RegExp) => inWindow().findByText(text, {}, { timeout: 3000 })
const said = () => screen.getByTestId('editor-said').textContent

describe('where it starts', () => {
  it('is the last item of the Write menu on a day’s pages', () => {
    const s = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Next spread' }))
    fireEvent.click(s.write())
    expect(screen.getAllByRole('menuitem').slice(-2).map((m) => m.textContent)).toEqual(['More prompts…', 'Paste in a diary…'])
  })
  it('is all there is on a cover, under the reason', () => {
    const s = setup()
    expect(s.write().disabled).toBe(false)
    fireEvent.click(s.write())
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Paste in a diary…'])
    const why = within(screen.getByRole('menu')).getByText("Go to a day's pages to write about it")
    expect(screen.getByRole('menu').getAttribute('aria-describedby')).toBe(why.id)
  })
  it('is off in a book without days, and says so', () => {
    const s = setup(bookOf([]))
    fireEvent.click(s.write())
    const item = screen.getByRole('menuitem', { name: 'Paste in a diary…' })
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(item.textContent).toContain('This book has no days yet')
    fireEvent.click(item)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('is in the Add drawer of a phone, on a cover too, and closes the drawer', () => {
    setup(undefined, PHONE)
    const add = within(screen.getByRole('toolbar', { name: 'Editor' })).getByRole('button', { name: 'Add' })
    fireEvent.click(add)
    expect(screen.getByRole('region', { name: 'Add to page 1' }).textContent).toContain("Go to a day's pages to write about it")
    fireEvent.click(screen.getByRole('button', { name: 'Paste in a diary…' }))
    expect(dialog()).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Add to page 1' })).toBeNull()
    press('Cancel')
    expect(document.activeElement).toBe(add)
  })
})

describe('step 1: paste', () => {
  it('has a box in the book’s language, a file button, Cancel and Next', () => {
    const s = setup(bookOf([4, 5], { lang: 'ne' }))
    s.open()
    expect(box().lang).toBe('ne')
    expect(document.activeElement).toBe(box())
    expect(inWindow().getByLabelText('Open a text file…')).toBeTruthy()
    expect(button('Next').disabled).toBe(true)
    type('  ')
    expect(button('Next').disabled).toBe(true)
    type('5 Nov Lukla')
    expect(button('Next').disabled).toBe(false)
    press('Cancel')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(s.write())
  })
  const pickFile = (...files: File[]) => fireEvent.change(inWindow().getByLabelText('Open a text file…'), { target: { files } })
  it('puts a file’s words after those in the box, a blank line between', async () => {
    const s = setup()
    s.open()
    pickFile(new File(['4 Nov\r\nTea'], 'one.txt'))
    await waitFor(() => expect(box().value).toBe('4 Nov\nTea'))
    pickFile(new File(['5 Nov\nRice'], 'two.txt'))
    await waitFor(() => expect(box().value).toBe('4 Nov\nTea\n\n5 Nov\nRice'))
  })
  it('refuses a file that is no plain text, and keeps the words', async () => {
    const s = setup()
    s.open(); type('5 Nov Lukla')
    pickFile(new File(['PK\x03\x04\0'], 'diary.docx'))
    expect((await inWindow().findByRole('alert')).textContent).toBe("This file isn't plain text. Open it, copy the words and paste them here.")
    expect(box().value).toBe('5 Nov Lukla')
  })
  it('says when the text is too long, and keeps it', () => {
    const s = setup()
    s.open(); type('a'.repeat(MAX_DIARY_CHARS + 1))
    expect(inWindow().getByRole('alert').textContent).toBe("That's too long to paste at once. Paste it in parts.")
    press('Next')
    expect(box().value).toHaveLength(MAX_DIARY_CHARS + 1)
    expect(document.activeElement).toBe(box())
    type('a'.repeat(MAX_DIARY_CHARS))
    expect(inWindow().queryByRole('alert')).toBeNull()
  })
  it('says when it splits into too many parts, or has no words', () => {
    const s = setup()
    s.open()
    type(Array.from({ length: 401 }, (_, i) => `Day ${i + 1}: Place ${i}\nWords`).join('\n\n'))
    press('Next')
    expect(inWindow().getByRole('alert').textContent).toBe('This splits into more than 400 parts. Paste it in smaller pieces.')
    type('-----')
    expect(inWindow().queryByRole('alert')).toBeNull()
    press('Next')
    expect(inWindow().getByRole('alert').textContent).toBe('There are no words in this text.')
  })
})

describe('step 2: check', () => {
  it('shows the parts in order, each a group with its heading, words and day', () => {
    const s = setup()
    s.check(THREE)
    expect(parts().map((p) => p.getAttribute('aria-label'))).toEqual(['4 Nov: Kathmandu', '5 Nov: Lukla', '7 Nov: Namche'])
    expect([0, 1, 2].map(shownDay)).toEqual(['Day 1 · 4 Nov · Kathmandu', 'Day 2 · 5 Nov', 'Day 3 · 7 Nov'])
    expect(Array.from(goes(0).options).map((o) => o.textContent)).toEqual(['Day 1 · 4 Nov · Kathmandu', 'Day 2 · 5 Nov', 'Day 3 · 7 Nov', 'Leave out'])
    expect(parts()[1].textContent).toContain('A very short runway.')
    expect(dialog().contains(document.activeElement)).toBe(true)
  })
  it('a part without a heading is named by its first words, and waits for a day', () => {
    const s = setup()
    s.check(`Before we left, everything was packed twice.\n\n${THREE}`)
    expect(parts()[0].getAttribute('aria-label')).toBe('Before we left, everything was packed twice.')
    expect(shownDay(0)).toBe('Choose a day…')
    send(0, 'Day 1 · 4 Nov · Kathmandu')
    expect(Array.from(goes(0).options).map((o) => o.textContent)).not.toContain('Choose a day…')
  })
  it('all the words on request, with a place to start a new part at each paragraph but the first', async () => {
    const s = setup()
    const long = 'We walked on and on along the river. '.repeat(20).trim()
    s.check(`4 Nov: Kathmandu\n${long}\nAt night it rained.\nThe roof held.`)
    expect(parts()[0].textContent).not.toContain('The roof held.')
    fireEvent.click(part(0).getByRole('button', { name: 'Show all the words' }))
    fireEvent.click(part(0).getByRole('button', { name: 'Show less' }))
    expect(parts()[0].textContent).not.toContain('The roof held.')
    fireEvent.click(part(0).getByRole('button', { name: 'Show all the words' }))
    expect(parts()[0].textContent).toContain('The roof held.')
    const starts = part(0).getAllByRole('button', { name: /^Start a new part here/ })
    expect(starts.map((b) => b.getAttribute('aria-label'))).toEqual(['Start a new part here: At night it rained.', 'Start a new part here: The roof held.'])
    fireEvent.click(starts[1])
    expect(parts()).toHaveLength(2)
    expect(shownDay(1)).toBe('Choose a day…')
    expect(document.activeElement).toBe(goes(1))
    expect(parts()[0].textContent).not.toContain('The roof held.')
    fireEvent.click(part(1).getByRole('button', { name: 'Join to the part above' }))
    expect(parts()).toHaveLength(1)
    expect(parts()[0].textContent).toContain('The roof held.')
  })
  it('joins a part to the one above, and splits it again', () => {
    const s = setup()
    s.check(THREE)
    expect(part(0).queryByRole('button', { name: 'Join to the part above' })).toBeNull()
    send(2, 'Day 1 · 4 Nov · Kathmandu')
    fireEvent.click(part(2).getByRole('button', { name: 'Join to the part above' }))
    fireEvent.click(part(1).getByRole('button', { name: 'Join to the part above' }))
    expect(parts()).toHaveLength(1)
    expect(parts()[0].textContent).toContain('7 Nov: Namche')
    const again = part(0).getByRole('button', { name: 'Split again' })
    expect(document.activeElement).toBe(again)
    fireEvent.click(again)
    expect(parts()).toHaveLength(2)
    expect(document.activeElement).toBe(part(1).getByRole('button', { name: 'Join to the part above' }))
    fireEvent.click(part(1).getByRole('button', { name: 'Split again' }))
    expect(parts()).toHaveLength(3)
    expect(shownDay(2)).toBe('Day 1 · 4 Nov · Kathmandu') // as it was chosen
  })
  it('starting a new part at a joined heading gives the heading back', () => {
    const s = setup()
    s.check(THREE)
    fireEvent.click(part(1).getByRole('button', { name: 'Join to the part above' }))
    fireEvent.click(part(0).getByRole('button', { name: 'Show all the words' }))
    fireEvent.click(part(0).getByRole('button', { name: 'Start a new part here: 5 Nov: Lukla' }))
    expect(parts().map((p) => p.getAttribute('aria-label'))).toEqual(['4 Nov: Kathmandu', '5 Nov: Lukla', '7 Nov: Namche'])
    expect(shownDay(1)).toBe('Day 2 · 5 Nov')
  })
  it('says why, where there is something to say', () => {
    const s = setup()
    s.check('6 Nov: Rest\nSlept.\n\n20 Dec 2024: Home\nCold.\n\n4 Nov: Kathmandu\nTea.\n5 nov kathmandu to lukla by a very small aeroplane it was\nMore.')
    expect(parts()[0].textContent).toContain('6 Nov is not in the book, so it goes with the day before.')
    expect(goes(0).getAttribute('aria-describedby')).toBeTruthy()
    expect(parts()[1].textContent).toContain('This date is not in the trip.')
    expect(parts()[2].textContent).toMatch(/There may be another date in here: '5 nov kathmandu.*…'/)
    expect(goes(2).getAttribute('aria-describedby')).toBeTruthy()
    send(0, 'Day 1 · 4 Nov · Kathmandu')
    expect(parts()[0].textContent).not.toContain('so it goes with the day before')
  })
  it('a "Day 3" that goes with the day before names its date', () => {
    const s = setup()
    s.check('Day 1 – 4 Nov: Kathmandu\nTea.\n\nDay 3\nSlept.')
    expect(shownDay(1)).toBe('Day 2 · 5 Nov')
    expect(parts()[1].textContent).toContain('6 Nov is not in the book, so it goes with the day before.')
  })
  it('asks once whether day or month is first, and those parts wait', () => {
    const s = setup(bookOf([], {
      pages: [pg('cover', 'cover'), pg('a', 'content', 1, [photo('p0')]), pg('b', 'content', 2, [photo('p1')]), pg('back', 'back')], picks: ['p0', 'p1'],
      photos: [{ id: 'p0', relPath: 'p0.jpg', size: 1, takenAt: '2024-05-11T10:00:00' }, { id: 'p1', relPath: 'p1.jpg', size: 1, takenAt: '2024-11-05T10:00:00' }],
    }))
    s.check('05/11: Lukla\nWindy.')
    const ask = within(inWindow().getByRole('radiogroup', { name: 'Is 05/11 the 5th of November or the 11th of May?' }))
    expect(shownDay(0)).toBe('Choose a day…')
    fireEvent.click(ask.getByRole('radio', { name: '5th of November' }))
    expect(shownDay(0)).toBe('Day 2 · 5 Nov')
    fireEvent.click(ask.getByRole('radio', { name: '11th of May' }))
    expect(shownDay(0)).toBe('Day 1 · 11 May')
  })
  it('asks once how the diary counts its days', () => {
    const s = setup()
    s.check('Day 1: Kathmandu\nTea.\n\nDay 3: Namche\nUphill.')
    const ask = within(inWindow().getByRole('radiogroup', { name: "Your diary counts days. Is its Day 3 the 6 Nov (counting every day) or 7 Nov (the book's Day 3)?" }))
    expect([0, 1].map(shownDay)).toEqual(['Day 1 · 4 Nov · Kathmandu', 'Choose a day…'])
    fireEvent.click(ask.getByRole('radio', { name: "7 Nov, the book's Day 3" }))
    expect(shownDay(1)).toBe('Day 3 · 7 Nov')
    fireEvent.click(ask.getByRole('radio', { name: '6 Nov, counting every day' }))
    expect(shownDay(1)).toBe('Day 2 · 5 Nov')
  })
  it('offers to join lines only when some were cut short', async () => {
    const s = setup()
    s.check(THREE)
    expect(inWindow().queryByRole('checkbox')).toBeNull()
    press('Back')
    type('4 Nov: Kathmandu\n\nWe woke early and went up to the roof to see the mountains, which\nwere hidden behind the clouds, so we had breakfast instead and then\nwalked to the old square, where the pigeons were already waiting for\nus.')
    press('Next')
    const tick = inWindow().getByRole('checkbox', { name: 'Join lines that were cut short' }) as HTMLInputElement
    expect(tick.checked).toBe(true)
    fireEvent.click(part(0).queryByRole('button', { name: 'Show all the words' })!)
    expect(part(0).queryAllByRole('button', { name: /^Start a new part/ })).toHaveLength(0)
    fireEvent.click(tick)
    expect(tick.checked).toBe(false)
    expect(part(0).queryAllByRole('button', { name: /^Start a new part/ })).toHaveLength(3)
  })
  it('refuses a new part past the 400th', () => {
    const s = setup()
    s.check(`${Array.from({ length: 400 }, (_, i) => `Day ${i + 1}: Place ${i}\nWords`).join('\n\n')}\nOne more line`)
    expect(parts()).toHaveLength(400)
    fireEvent.click(part(399).getByRole('button', { name: 'Show all the words' }))
    fireEvent.click(part(399).getByRole('button', { name: /^Start a new part here/ }))
    expect(parts()).toHaveLength(400)
    expect(inWindow().getByRole('alert').textContent).toBe('This splits into more than 400 parts. Paste it in smaller pieces.')
  }, 30_000)
})

describe('what will happen', () => {
  it('is said once the choices have rested', async () => {
    const s = setup()
    s.check(THREE)
    const line = await count('3 parts on 3 pages. The book stays at 8 pages.')
    expect(line.closest('[role=status]')).toBeTruthy()
    send(2, 'Leave out')
    expect(line.dataset.stale).toBe('true')
    expect(line.textContent).toContain('3 parts')
    expect((await count('2 parts on 2 pages. The book stays at 8 pages.')).dataset.stale).toBeUndefined()
    send(1, 'Leave out')
    await count('1 part on 1 page. The book stays at 8 pages.')
    send(0, 'Leave out')
    await count('Every part is left out, so there is nothing to add.')
    expect(button('Add to the book').disabled).toBe(true)
  })
  it('says how the book grows', async () => {
    const s = setup(bookOf([4, 5]))
    s.check('4 Nov: Kathmandu\nTea.\n\n5 Nov: Lukla\nWind.')
    await count('2 parts on 2 pages. The book grows from 4 to 8 pages.')
  })
  it('while parts wait, Add goes to the first and says how many', async () => {
    const s = setup()
    s.check('Packing.\n\n4 Nov: Kathmandu\nTea.\n\n20 Dec 2024: Home\nCold.')
    expect(inWindow().getByText('2 parts still need a day.').closest('[role=status]')).toBeTruthy()
    press('Add to the book')
    expect(dialog()).toBeTruthy()
    expect(document.activeElement).toBe(goes(0))
    expect(inWindow().getByRole('alert').textContent).toBe('2 parts still need a day.')
    send(0, 'Leave out')
    press('Add to the book')
    expect(document.activeElement).toBe(goes(2))
    expect(inWindow().getByRole('alert').textContent).toBe('1 part still needs a day.')
    expect(s.undoSteps()).toBe(0)
  })
  it('adds nothing when a saved book could not have so many pages', async () => {
    const b = bookOf([4])
    const full = { ...b, pages: [...b.pages.slice(0, 2), ...Array.from({ length: LIMITS.pages - 4 }, (_, i) => pg(`x${i}`, 'content')), pg('n', 'notes', undefined, [photo('p0')]), b.pages.at(-1)!] }
    const s = setup(full)
    s.check(`4 Nov: Kathmandu\n${'We walked on along the river. '.repeat(1500)}`)
    await count(/a saved book can have at most 2,000/)
    press('Add to the book')
    expect(await inWindow().findByRole('alert')).toBeTruthy()
    expect(s.api().canUndo).toBe(false)
  }, 60_000)
})

describe('adding', () => {
  it('puts each part on its day as one undo step, shows the first page and says so', async () => {
    const s = setup()
    s.check(THREE)
    await count(/^3 parts/)
    press('Add to the book')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(said()).toBe('Added 3 parts of your diary.')
    expect([1, 2, 3].map(s.answers)).toEqual([['Eggs and tea on the roof.'], ['A very short runway.'], ['Uphill all day.']])
    expect(screen.getByTestId('spread').textContent).toContain('Eggs and tea on the roof.')
    expect(document.activeElement).toBe(s.write())
    expect(fromJson(toJson(s.api().book)).pages).toHaveLength(8)
    expect(s.undoSteps()).toBe(1)
  })
  it('adds at once what was just changed', async () => {
    const s = setup()
    s.check(THREE)
    await count(/^3 parts/)
    send(1, 'Leave out')
    press('Add to the book')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(said()).toBe('Added 2 parts of your diary.')
    expect([1, 2, 3].map((d) => s.answers(d).length)).toEqual([1, 0, 1])
  })
  it('adds when the fonts have come, if pressed before', async () => {
    const s = setup()
    s.check('4 Nov: Kathmandu\nTea.')
    press('Add to the book')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(said()).toBe('Added 1 part of your diary.')
    expect(s.undoSteps()).toBe(1)
  })
  it('a part on another day than its own keeps its date', async () => {
    const s = setup()
    s.check('6 Nov: Rest day\nSlept.')
    press('Add to the book')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(s.api().book.pages.flatMap((p) => p.elements).some((e) => e.type === 'text' && e.role === 'prompt' && e.text === '6 Nov · Rest day')).toBe(true)
  })
  it('opened again: all of it is in the book; after undo it goes in again as it was chosen', async () => {
    const s = setup()
    s.check(THREE)
    send(2, 'Day 1 · 4 Nov · Kathmandu')
    await count(/^3 parts/)
    press('Add to the book')
    s.open()
    expect([0, 1, 2].map(shownDay)).toEqual(['Leave out', 'Leave out', 'Leave out'])
    expect(parts()[0].textContent).toContain('Already in the book.')
    expect(button('Add to the book').disabled).toBe(true)
    // It can still be put in a second time, by hand.
    send(1, 'Day 3 · 7 Nov')
    expect(shownDay(1)).toBe('Day 3 · 7 Nov')
    send(1, 'Day 2 · 5 Nov')
    press('Cancel')
    act(() => s.api().undo())
    s.open()
    expect([0, 1, 2].map(shownDay)).toEqual(['Day 1 · 4 Nov · Kathmandu', 'Day 2 · 5 Nov', 'Day 1 · 4 Nov · Kathmandu'])
    press('Add to the book')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(s.answers(1)).toEqual(['Eggs and tea on the roof.', 'Uphill all day.'])
  })
})

describe('what was added and changed since', () => {
  it('a part corrected on its page still counts as in the book, until it is undone', async () => {
    const s = setup()
    s.check(THREE)
    await count(/^3 parts/)
    press('Add to the book')
    act(() => s.api().apply((b) => ({ ...b, pages: b.pages.map((p) => ({ ...p, elements: p.elements.map((e) => (e.type === 'text' && e.text === 'A very short runway.' ? { ...e, text: 'A very short, steep runway.' } : e)) })) })))
    s.open()
    expect([0, 1, 2].map(shownDay)).toEqual(['Leave out', 'Leave out', 'Leave out'])
    expect(parts()[1].textContent).toContain('Already in the book.')
    press('Cancel')
    act(() => { s.api().undo(); s.api().undo() })
    s.open()
    expect(shownDay(1)).toBe('Day 2 · 5 Nov')
  })
  it('a part put in a second time by hand keeps its day after undo', async () => {
    const s = setup()
    s.check(THREE)
    await count(/^3 parts/)
    press('Add to the book')
    s.open()
    send(1, 'Day 3 · 7 Nov')
    press('Add to the book')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    act(() => s.api().undo())
    s.open()
    expect([0, 1, 2].map(shownDay)).toEqual(['Leave out', 'Day 3 · 7 Nov', 'Leave out'])
  })
})

describe('closing, going back', () => {
  it('Escape, Cancel and a click beside the window keep everything', () => {
    const s = setup()
    s.check(THREE)
    const n = parts().length
    send(0, 'Leave out')
    fireEvent.click(part(2).getByRole('button', { name: 'Join to the part above' }))
    const closers = [
      () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' }),
      () => press('Cancel'),
      () => { const back = dialog().parentElement!; fireEvent.pointerDown(back); fireEvent.click(back) },
    ]
    for (const close of closers) {
      close()
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(document.activeElement).toBe(s.write())
      s.open()
      expect(parts()).toHaveLength(n - 1)
      expect(shownDay(0)).toBe('Leave out')
    }
  })
  it('Back and Next keep the choices while the text is the same', () => {
    const s = setup()
    s.check(THREE)
    send(0, 'Leave out')
    press('Back')
    expect(box().value).toBe(THREE)
    expect(dialog().contains(document.activeElement)).toBe(true)
    press('Next')
    expect(shownDay(0)).toBe('Leave out')
    press('Back'); type(`${THREE} More.`); press('Next')
    expect(shownDay(0)).toBe('Day 1 · 4 Nov · Kathmandu')
  })
  it('text in the box is kept when closed before Next', () => {
    const s = setup()
    s.open(); type('5 Nov Lukla'); press('Cancel'); s.open()
    expect(box().value).toBe('5 Nov Lukla')
  })
  it('a second press of a double click on Next does not add', () => {
    const s = setup()
    s.open(); type(THREE)
    const at = { detail: 1, clientX: 200, clientY: 200 }
    fireEvent.click(button('Next'), at)
    fireEvent.pointerDown(button('Add to the book'), at)
    fireEvent.click(button('Add to the book'), { ...at, detail: 2 })
    expect(dialog()).toBeTruthy()
    expect(s.api().canUndo).toBe(false)
  })
})

it('stands above the keyboard of a phone', () => {
  class Viewport extends EventTarget { height = 468; offsetTop = 0; scale = 1 }
  window.innerHeight = 768
  Object.defineProperty(window, 'visualViewport', { value: new Viewport(), configurable: true })
  setup(undefined, PHONE)
  fireEvent.click(within(screen.getByRole('toolbar', { name: 'Editor' })).getByRole('button', { name: 'Add' }))
  fireEvent.click(screen.getByRole('button', { name: 'Paste in a diary…' }))
  expect(dialog().parentElement!.style.getPropertyValue('--tb-covered')).toBe('300px')
})
