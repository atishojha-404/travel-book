// @vitest-environment happy-dom
// The Book language select in the Book style panel: under the style choice, six languages, one undo step and no
// version for a change, and the note for books built before the app recorded its words.
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Book, Page, PageKind } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import type { AssetSource } from '../../src/ui/assets'
import { AssetContext } from '../../src/ui/assets'
import { BookStylePanel } from '../../src/ui/Editor/BookStylePanel'
import { Editor } from '../../src/ui/Editor/Editor'
import type { NewVersion } from '../../src/platform/versions'
import { BookProvider, useBook } from '../../src/ui/useBook'

// No IndexedDB here: the panel's Looks section lists no saved looks.
vi.mock('../../src/platform/looks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/platform/looks')>()),
  listLooks: vi.fn(async () => []),
}))

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const pg = (id: string, kind: PageKind): Page => ({ id, kind, background: 'lined', elements: [] })
const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: vi.fn() }

const HINT = 'Dates and headings the app writes. Words you changed stay as they are.'
const note = (language: string) => `Pages built before this version keep their headings. Rebuild layout to write them in ${language}.`

function setup(extra: Partial<Book> = {}) {
  const book: Book = { ...newBook('T', 'A'), pages: [pg('cover', 'cover'), pg('c1', 'content'), pg('c2', 'content'), pg('back', 'back')], ...extra }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const keep = vi.fn(async (_v: NewVersion) => ({ stored: true }))
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}} keep={keep} newestVersionAt={async () => null}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} initialSpread={0} />
    </BookProvider>,
  )
  const open = () => {
    fireEvent.click(r.getByRole('button', { name: 'Book style' }))
    return r.getByRole('dialog', { name: 'Book style' })
  }
  return { ...r, api: () => api, open, keep }
}

/** The panel alone, for a book with no pages (the editor needs pages). */
function panelAlone(extra: Partial<Book> = {}) {
  const book: Book = { ...newBook('T', 'A'), pages: [], ...extra }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}} keep={vi.fn(async () => ({ stored: true }))} newestVersionAt={async () => null}>
      <AssetContext.Provider value={assets}>
        <BookStylePanel onClose={() => {}} returnFocusTo={{ current: null }} items={[]} />
      </AssetContext.Provider>
    </BookProvider>,
  )
  return r.getByRole('dialog', { name: 'Book style' })
}

describe('language-ui', () => {
  it('the select sits under the style choice with six languages in order and the hint', () => {
    const panel = setup().open()
    const select = within(panel).getByRole('combobox', { name: 'Book language' }) as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['English', 'हिन्दी (Hindi)', 'नेपाली (Nepali)', 'Français (French)', 'Español (Spanish)', 'Deutsch (German)'])
    expect(select.value).toBe('en')
    expect(within(panel).getByText(HINT)).toBeTruthy()
    // Under the style choice, before the cover section.
    const styles = panel.querySelector('.tb-bookstyle__styles')!
    const cover = within(panel).getByRole('heading', { name: 'Front cover' })
    expect(styles.compareDocumentPosition(select) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(select.compareDocumentPosition(cover) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('choosing French sets the language as one undo step and keeps no version', () => {
    const t = setup()
    const before = t.api().book
    const panel = t.open()
    const select = within(panel).getByRole('combobox', { name: 'Book language' }) as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'fr' } })
    expect(t.api().book.lang).toBe('fr')
    expect(select.value).toBe('fr')
    expect(t.keep).not.toHaveBeenCalled()
    act(() => t.api().undo())
    expect(t.api().book).toBe(before)
    expect(t.api().canUndo).toBe(false)
  })

  it('an older English book shows no note: it has nothing to rewrite', () => {
    const panel = setup().open()
    const select = within(panel).getByRole('combobox', { name: 'Book language' })
    expect(within(panel).queryByText(/Pages built before this version/)).toBeNull()
    expect(select.getAttribute('aria-describedby')!.split(' ')).toHaveLength(1)
  })

  it('an older book shows the note once a language other than English is chosen, described by the select', () => {
    const t = setup()
    const panel = t.open()
    const select = within(panel).getByRole('combobox', { name: 'Book language' })
    fireEvent.change(select, { target: { value: 'hi' } })
    const shown = within(panel).getByText(note('हिन्दी'))
    expect(shown.id).toBeTruthy()
    expect(select.getAttribute('aria-describedby')!.split(' ')).toContain(shown.id)
    fireEvent.change(select, { target: { value: 'en' } })
    expect(within(panel).queryByText(/Pages built before this version/)).toBeNull()
  })

  it('an older Hindi book shows the note in Hindi', () => {
    const panel = setup({ lang: 'hi' }).open()
    expect(within(panel).getByText(note('हिन्दी'))).toBeTruthy()
  })

  it('a book marked ready shows no note', () => {
    const panel = setup({ langReady: true, lang: 'de' }).open()
    expect((within(panel).getByRole('combobox', { name: 'Book language' }) as HTMLSelectElement).value).toBe('de')
    expect(within(panel).queryByText(/Pages built before this version/)).toBeNull()
  })

  it('a book with no pages shows no note', () => {
    const panel = panelAlone()
    expect(within(panel).getByRole('combobox', { name: 'Book language' })).toBeTruthy()
    expect(within(panel).queryByText(/Pages built before this version/)).toBeNull()
  })
})
