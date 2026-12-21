// @vitest-environment happy-dom
// Saved looks in the Book style panel (save, use, manage) and on the Pick screen before the first build. The browser
// store and the file picker are replaced by in-memory fakes; lookFromFile is the real one.
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lookOf, type Look } from '../../src/core/bookLook'
import type { Book, Element, Page, PageKind } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { toJson } from '../../src/core/serialize'
import type { NewVersion } from '../../src/platform/versions'
import type { SavedLook } from '../../src/platform/looks'
import type { AssetSource } from '../../src/ui/assets'
import { AssetContext } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { PickScreen } from '../../src/ui/PickScreen'
import { BookProvider, useBook } from '../../src/ui/useBook'

const fake = vi.hoisted(() => ({
  looks: [] as SavedLook[],
  fail: false,
  file: null as string | null,
  n: 0,
}))

vi.mock('../../src/platform/looks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/platform/looks')>()
  return {
    ...real,
    listLooks: vi.fn(async () => {
      if (fake.fail) throw new Error('no store')
      return [...fake.looks].sort((a, b) => b.savedAt - a.savedAt)
    }),
    saveLook: vi.fn(async (name: string, look: Look) => {
      if (fake.looks.length >= real.LOOKS_MAX) throw new Error(real.LOOKS_FULL)
      const s: SavedLook = { id: `look-${++fake.n}`, name: name.trim(), savedAt: 1000 + fake.n, look }
      fake.looks.push(s)
      return s
    }),
    renameLook: vi.fn(async (id: string, name: string) => {
      fake.looks = fake.looks.map((l) => (l.id === id ? { ...l, name: name.trim() } : l))
    }),
    deleteLook: vi.fn(async (id: string) => { fake.looks = fake.looks.filter((l) => l.id !== id) }),
  }
})
vi.mock('../../src/ui/LookFilePicker', () => ({ pickLookFile: vi.fn(async () => fake.file) }))

import { saveLook } from '../../src/platform/looks'

beforeEach(() => { fake.looks = []; fake.fail = false; fake.file = null; fake.n = 0 })
afterEach(() => { cleanup(); vi.clearAllMocks() })

const pg = (id: string, kind: PageKind, extra: Partial<Page> = {}, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements, ...extra })
const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: vi.fn() }

function bookWithPages(title = 'Ladakh 2024'): Book {
  return {
    ...newBook(title, 'A'),
    pages: [pg('cover', 'cover', { background: 'kraft' }), pg('crew', 'crew'), pg('c1', 'content'), pg('c2', 'content'), pg('back', 'back', { background: 'kraft' })],
  }
}

/** A Scrapbook look with a cloth cover on A5 pages. */
function scrapLook(): Look {
  return {
    ...lookOf(newBook('x', 'y')),
    theme: 'scrapbook',
    cover: { design: 'cloth', clothColor: '#7a2e2e' },
    trim: { w: 148, h: 210, preset: 'A5' },
  }
}
const saved = (id: string, name: string, savedAt: number, look: Look = scrapLook()): SavedLook => ({ id, name, savedAt, look })

function setupPanel(book: Book = bookWithPages()) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const keep = vi.fn(async (_v: NewVersion) => ({ stored: true }))
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}} keep={keep} newestVersionAt={async () => null}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} />
    </BookProvider>,
  )
  const open = () => {
    fireEvent.click(r.getByRole('button', { name: 'Book style' }))
    return r.getByRole('dialog', { name: 'Book style' })
  }
  return { ...r, api: () => api, open, keep }
}

function setupPick(opts: { pages?: boolean } = {}) {
  const book: Book = { ...newBook('Spiti', 'A'), pages: opts.pages ? [pg('cover', 'cover', { background: 'kraft' })] : [] }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const keep = vi.fn(async (_v: NewVersion) => ({ stored: true }))
  const r = render(
    <AssetContext.Provider value={assets}>
      <BookProvider initial={book} folderKey="k" save={async () => {}} keep={keep} newestVersionAt={async () => null}>
        <Probe />
        <PickScreen items={[]} videos={[]} perDay={8} onPerDay={() => {}} onBuild={() => {}} onTrim={() => {}} hasPages={!!opts.pages} busy={false} />
      </BookProvider>
    </AssetContext.Provider>,
  )
  return { ...r, api: () => api, keep }
}

describe('looks in the Book style panel', () => {
  it('Save this look saves lookOf with the default name and shows Saved', async () => {
    const t = setupPanel()
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Save this look' }))
    const name = within(panel).getByRole('textbox', { name: 'Name of the look' }) as HTMLInputElement
    expect(name.value).toBe('Ladakh 2024')
    expect(name.maxLength).toBe(60)
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(within(panel).getByText('Saved "Ladakh 2024".')).toBeTruthy())
    expect(saveLook).toHaveBeenCalledWith('Ladakh 2024', lookOf(t.api().book))
    expect(fake.looks).toHaveLength(1)
    expect(within(panel).queryByRole('textbox', { name: 'Name of the look' })).toBeNull()
  })

  it('saving the 21st shows the LOOKS_FULL message', async () => {
    fake.looks = Array.from({ length: 20 }, (_, i) => saved(`s${i}`, `Look ${i}`, i))
    const t = setupPanel()
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Save this look' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(within(panel).getByText('You can keep 20 looks. Delete one to save this one.')).toBeTruthy())
    expect(within(panel).queryByText(/Couldn't save the look/)).toBeNull()
    expect(fake.looks).toHaveLength(20)
  })

  it('another save failure shows Couldn\'t save the look with its reason', async () => {
    vi.mocked(saveLook).mockRejectedValueOnce(new Error('QuotaExceededError'))
    const t = setupPanel()
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Save this look' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(within(panel).getByText("Couldn't save the look: QuotaExceededError")).toBeTruthy())
  })

  it('Use a saved look keeps a before-look version, keeps the page size and shows the page-size message', async () => {
    fake.looks = [saved('old', 'Older', 1), saved('new', 'Kerala', 2)]
    const t = setupPanel()
    const trim = t.api().book.trim
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Use a saved look' }))
    const items = await waitFor(() => {
      const its = within(panel).getAllByRole('menuitem')
      expect(its).toHaveLength(3)
      return its
    })
    // Newest first, then the file.
    expect(items.map((i) => i.textContent)).toEqual(['Kerala', 'Older', "From another book's file…"])
    fireEvent.click(items[0])
    await waitFor(() => expect(within(panel).getByText('Used "Kerala". The page size stays at 8 in square; change it under Page size.')).toBeTruthy())
    expect(t.keep).toHaveBeenCalledTimes(1)
    expect(t.keep.mock.calls[0][0].reason).toBe('before-look')
    expect(t.api().book.theme).toBe('scrapbook')
    expect(t.api().book.cover?.design).toBe('cloth')
    expect(t.api().book.trim).toEqual(trim)
    // One undo step.
    act(() => t.api().undo())
    expect(t.api().book.theme).toBe('diary')
  })

  it('a look of the same page size just says Used', async () => {
    fake.looks = [saved('same', 'Same size', 1, { ...scrapLook(), trim: newBook('a', 'b').trim })]
    const t = setupPanel()
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Use a saved look' }))
    fireEvent.click(await within(panel).findByRole('menuitem', { name: 'Same size' }))
    await waitFor(() => expect(within(panel).getByText('Used "Same size".')).toBeTruthy())
  })

  it('Escape in the saved-look menu or the name form closes only that, not the panel', async () => {
    fake.looks = [saved('new', 'Kerala', 2)]
    const t = setupPanel()
    const panel = t.open()
    const menuButton = within(panel).getByRole('button', { name: 'Use a saved look' })
    fireEvent.click(menuButton)
    const item = await within(panel).findByRole('menuitem', { name: 'Kerala' })
    fireEvent.keyDown(item, { key: 'Escape' })
    expect(within(panel).queryByRole('menu')).toBeNull()
    expect(t.queryByRole('dialog', { name: 'Book style' })).not.toBeNull()

    fireEvent.click(within(panel).getByRole('button', { name: 'Save this look' }))
    const name = within(panel).getByRole('textbox', { name: 'Name of the look' })
    fireEvent.keyDown(name, { key: 'Escape' })
    expect(within(panel).queryByRole('textbox', { name: 'Name of the look' })).toBeNull()
    expect(t.queryByRole('dialog', { name: 'Book style' })).not.toBeNull()
    expect(document.activeElement).toBe(within(panel).getByRole('button', { name: 'Save this look' }))

    // Elsewhere in the panel Escape still closes it.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(t.queryByRole('dialog', { name: 'Book style' })).toBeNull()
  })

  it('opening the saved-look menu scrolls the whole list into view', async () => {
    const scroll = vi.fn()
    const before = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    try {
      const t = setupPanel()
      const panel = t.open()
      fireEvent.click(within(panel).getByRole('button', { name: 'Use a saved look' }))
      const menu = await within(panel).findByRole('menu')
      await waitFor(() => expect(scroll.mock.contexts).toContain(menu))
    } finally { Element.prototype.scrollIntoView = before }
  })

  it('a double submit of the name form saves once', async () => {
    let done!: () => void
    vi.mocked(saveLook).mockImplementationOnce(async (name: string, look: Look) => {
      await new Promise<void>((r) => { done = r })
      const s: SavedLook = { id: 'look-x', name, savedAt: 1, look }
      fake.looks.push(s)
      return s
    })
    const t = setupPanel()
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Save this look' }))
    const save = within(panel).getByRole('button', { name: 'Save' })
    fireEvent.click(save)
    fireEvent.click(save)
    await waitFor(() => expect(saveLook).toHaveBeenCalled())
    await act(async () => { done() })
    await waitFor(() => expect(within(panel).getByText('Saved "Ladakh 2024".')).toBeTruthy())
    expect(saveLook).toHaveBeenCalledTimes(1)
  })

  it('Manage looks renames and deletes after confirming', async () => {
    fake.looks = [saved('a', 'Kerala', 2), saved('b', 'Goa', 1)]
    const t = setupPanel()
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Manage looks…' }))
    const dialog = t.getByRole('dialog', { name: 'Saved looks' })
    const row = await within(dialog).findByTestId('look-row-a')
    fireEvent.click(within(row).getByRole('button', { name: 'Rename' }))
    const input = within(row).getByRole('textbox', { name: 'New name for Kerala' })
    fireEvent.change(input, { target: { value: 'Kerala monsoon' } })
    fireEvent.click(within(row).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(within(dialog).getByText('Kerala monsoon')).toBeTruthy())
    expect(fake.looks.find((l) => l.id === 'a')?.name).toBe('Kerala monsoon')

    fireEvent.click(within(within(dialog).getByTestId('look-row-b')).getByRole('button', { name: 'Delete' }))
    const confirm = t.getByRole('alertdialog')
    expect(confirm.textContent).toContain('Delete the look "Goa"? Books that used it keep their look.')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(fake.looks).toHaveLength(2)
    fireEvent.click(within(within(dialog).getByTestId('look-row-b')).getByRole('button', { name: 'Delete' }))
    fireEvent.click(within(t.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(within(dialog).queryByTestId('look-row-b')).toBeNull())
    expect(fake.looks.map((l) => l.id)).toEqual(['a'])

    // The panel's menu follows the store.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Use a saved look' }))
    await waitFor(() => expect(within(panel).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Kerala monsoon', "From another book's file…"]))
  })

  it('a failing store still offers the file in the menu', async () => {
    fake.fail = true
    const t = setupPanel()
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Use a saved look' }))
    await waitFor(() => expect(within(panel).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(["From another book's file…"]))
  })

  it('a look from another book\'s file is used under that book\'s title, without its page size', async () => {
    const other: Book = { ...bookWithPages('Rajasthan'), theme: 'scrapbook', trim: { w: 148, h: 210, preset: 'A5' } }
    fake.file = toJson(other)
    const t = setupPanel()
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Use a saved look' }))
    fireEvent.click(await within(panel).findByRole('menuitem', { name: "From another book's file…" }))
    await waitFor(() => expect(within(panel).getByText(/^Used "Rajasthan"\./)).toBeTruthy())
    expect(t.api().book.theme).toBe('scrapbook')
    expect(t.api().book.title).toBe('Ladakh 2024')
    expect(t.keep.mock.calls[0][0].reason).toBe('before-look')
  })

  it("a junk file shows This isn't a Travel Book file. and changes nothing", async () => {
    fake.file = '{"not": "a book"}'
    const t = setupPanel()
    const before = t.api().book
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Use a saved look' }))
    fireEvent.click(await within(panel).findByRole('menuitem', { name: "From another book's file…" }))
    await waitFor(() => expect(within(panel).getByText("This isn't a Travel Book file.")).toBeTruthy())
    expect(t.api().book).toBe(before)
    expect(t.keep).not.toHaveBeenCalled()
  })
})

describe('looks on the Pick screen', () => {
  it('Pick screen lists saved looks before the first build and Use it applies page size too', async () => {
    fake.looks = [saved('old', 'Older', 1), saved('new', 'Kerala', 2)]
    const t = setupPick()
    const select = await waitFor(() => {
      const s = t.getByRole('combobox', { name: 'Start from a look:' }) as HTMLSelectElement
      expect(s.options).toHaveLength(3)
      return s
    })
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['Kerala', 'Older', "From another book's file…"])
    expect(select.value).toBe('new')
    fireEvent.click(t.getByRole('button', { name: 'Use it' }))
    await waitFor(() => expect(t.getByText('Using "Kerala".')).toBeTruthy())
    expect(t.api().book.theme).toBe('scrapbook')
    expect(t.api().book.cover?.design).toBe('cloth')
    expect(t.api().book.trim).toEqual({ w: 148, h: 210, preset: 'A5' })
    expect(t.keep).not.toHaveBeenCalled()
  })

  it('the file option on the Pick screen reads another book', async () => {
    fake.looks = [saved('new', 'Kerala', 2)]
    fake.file = toJson({ ...bookWithPages('Rajasthan'), theme: 'scrapbook' })
    const t = setupPick()
    const select = await t.findByRole('combobox', { name: 'Start from a look:' })
    await waitFor(() => expect((select as HTMLSelectElement).options).toHaveLength(2))
    fireEvent.change(select, { target: { value: 'file' } })
    fireEvent.click(t.getByRole('button', { name: 'Use it' }))
    await waitFor(() => expect(t.getByText('Using "Rajasthan".')).toBeTruthy())
    expect(t.api().book.title).toBe('Spiti')
  })

  it('with no saved looks only the plain button shows, and a junk file changes nothing', async () => {
    fake.fail = true
    fake.file = 'junk'
    const t = setupPick()
    const button = await t.findByRole('button', { name: 'Use the look of another book…' })
    expect(t.queryByRole('combobox', { name: 'Start from a look:' })).toBeNull()
    const before = t.api().book
    fireEvent.click(button)
    await waitFor(() => expect(t.getByText("This isn't a Travel Book file.")).toBeTruthy())
    expect(t.api().book).toBe(before)
  })

  it('the plain button does not show before the saved looks have loaded', async () => {
    fake.looks = [saved('new', 'Kerala', 2)]
    const { listLooks } = await import('../../src/platform/looks')
    let release!: () => void
    vi.mocked(listLooks).mockImplementationOnce(async () => { await new Promise<void>((r) => { release = r }); return [...fake.looks] })
    const t = setupPick()
    await act(async () => {})
    expect(t.queryByRole('button', { name: 'Use the look of another book…' })).toBeNull()
    await act(async () => { release() })
    await t.findByRole('combobox', { name: 'Start from a look:' })
    expect(t.queryByRole('button', { name: 'Use the look of another book…' })).toBeNull()
  })

  it('the look line sits on its own row directly above Build book', async () => {
    fake.looks = [saved('new', 'Kerala', 2)]
    const t = setupPick()
    const select = await waitFor(() => t.getByRole('combobox', { name: 'Start from a look:' }))
    const row = select.closest('.tb-pick__look') as HTMLElement
    const build = t.getByRole('button', { name: 'Build book' })
    expect(row).toBeTruthy()
    expect(row.contains(build)).toBe(false)
    expect(build.previousElementSibling).toBe(row)
    expect(row.parentElement).toBe(build.parentElement)
    expect(build.parentElement?.classList.contains('tb-pick__end')).toBe(true)
  })

  it('Pick screen hides the line once the book has pages', async () => {
    fake.looks = [saved('new', 'Kerala', 2)]
    const t = setupPick({ pages: true })
    await act(async () => {})
    expect(t.queryByRole('combobox', { name: 'Start from a look:' })).toBeNull()
    expect(t.queryByRole('button', { name: 'Use the look of another book…' })).toBeNull()
    expect(t.queryByRole('button', { name: 'Use it' })).toBeNull()
  })
})
