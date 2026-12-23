// @vitest-environment happy-dom
// The workspace header on phones and tablets: one row, with the steps and the seldom-used buttons in menus.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type Page } from '../../src/core/model'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import type { SaveOutcome } from '../../src/platform/project'
import type { AssetSource } from '../../src/ui/assets'
import { BookProvider, useBook } from '../../src/ui/useBook'
import { Workspace } from '../../src/ui/Workspace'

beforeEach(() => { vi.stubGlobal('fetch', async () => new Response('[]')) })
afterEach(() => cleanup())

const WIDE: Arrangement = { size: 'wide', sideways: true }, MEDIUM: Arrangement = { size: 'medium', sideways: false }, SMALL: Arrangement = { size: 'small', sideways: false }
const assets: AssetSource = { photoUrl: async () => null as never, userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }
const pages: Page[] = (['cover', 'crew', 'dedication', 'back'] as const).map((kind) => ({ id: kind, kind, background: 'lined', elements: [] }))

function setup(at: Arrangement, { built = false, persist = vi.fn(async () => ({ target: 'folder' as const, userStickers: [] })) }: { built?: boolean; persist?: (b: Book) => Promise<SaveOutcome> } = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const onChangeFolder = vi.fn()
  const view = (a: Arrangement) => (
    <ArrangementContext.Provider value={a}>
      <BookProvider initial={{ ...newBook('Goa', 'Atish'), pages: built ? pages : [] }} folderKey="k" save={async () => {}} persist={persist} newestVersionAt={async () => null}>
        <Probe />
        <Workspace assets={assets} items={[]} videos={[]} features={new Map()} phase="done" autoPick={false} onChangeFolder={onChangeFolder}
          status={<div data-testid="status">status</div>} folder={{ name: 'Goa trip', canWrite: true } as never} folderKey="k" />
      </BookProvider>
    </ArrangementContext.Provider>
  )
  const r = render(view(at))
  return { ...r, api: () => api, turn: (a: Arrangement) => r.rerender(view(a)), onChangeFolder }
}
const header = () => screen.getByRole('banner')
const names = (root: HTMLElement) => within(root).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)
const more = () => within(header()).getByRole('button', { name: 'More options' })
const choose = (name: string) => { fireEvent.click(more()); fireEvent.click(screen.getByRole('menuitem', { name })) }

describe('the header', () => {
  it('is unchanged on a laptop', () => {
    setup(WIDE, { built: true })
    expect(names(header())).toEqual(['1Pick', '2Crew', '3Edit', '4Export', 'Undo', 'Redo', 'Save', 'Versions', 'Change folder', 'Credits & licences'])
  })

  it('on a phone has the steps in a menu, saying why one cannot be chosen yet', () => {
    setup(SMALL)
    expect(names(header())).toEqual(['Step: Pick', 'Undo', 'Redo', 'Save', 'More options'])
    fireEvent.click(screen.getByRole('button', { name: 'Step: Pick' }))
    const edit = screen.getByRole('menuitem', { name: 'Edit' })
    expect(edit.getAttribute('aria-disabled')).toBe('true')
    expect(edit.textContent).toContain('Build the book first')
    expect(screen.getByRole('menuitem', { name: 'Pick' }).getAttribute('aria-current')).toBe('step')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Crew' }))
    expect(screen.getByRole('button', { name: 'Step: Crew' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'New person name' })).toBeTruthy()
  })

  it('on a tablet keeps the four steps', () => {
    setup(MEDIUM, { built: true })
    expect(names(header())).toEqual(['1Pick', '2Crew', '3Edit', '4Export', 'Undo', 'Redo', 'Save', 'More options'])
  })

  for (const [name, at] of [['phone', SMALL], ['tablet', MEDIUM]] as const) {
    it(`on a ${name} the menu does what the buttons did, and gives the focus back`, async () => {
      const w = setup(at)
      choose('Change folder')
      expect(w.onChangeFolder).toHaveBeenCalledTimes(1)
      choose('Credits & licences')
      fireEvent.keyDown(screen.getByTestId('credits-dialog'), { key: 'Escape' })
      expect(screen.queryByTestId('credits-dialog')).toBeNull()
      expect(document.activeElement).toBe(more())
      choose('Versions')
      const versions = await screen.findByRole('dialog', { name: /versions/i })
      fireEvent.keyDown(versions, { key: 'Escape' })
      expect(document.activeElement).toBe(more())
    })
  }

  it('says the folder and how the book is saved in the menu', () => {
    setup(SMALL)
    fireEvent.click(more())
    const menu = document.querySelector('.tb-menu__list')!
    expect(menu.textContent).toContain('Goa trip')
    expect(menu.textContent).toContain('Unsaved changes')
  })

  it('keeps the whole words of the save mark for screen readers', () => {
    setup(SMALL)
    const mark = screen.getByTestId('project-status')
    expect(mark.dataset.state).toBe('unsaved')
    expect(mark.textContent).toBe('Unsaved changes')
    expect(mark.title).toBe('Unsaved changes')
  })

  for (const [name, at] of [['laptop', WIDE], ['tablet', MEDIUM], ['phone', SMALL]] as const) {
    it(`shows why saving failed on a ${name}`, async () => {
      setup(at, { persist: async () => { throw new Error('disk full') } })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(screen.getAllByRole('alert').map((a) => a.textContent).join()).toContain('disk full'))
      expect(screen.getAllByText(/disk full/)).toHaveLength(1)
    })
  }

  it('keeps an open dialog when the window changes', () => {
    const w = setup(WIDE)
    fireEvent.click(screen.getByRole('button', { name: 'Credits & licences' }))
    const dialog = screen.getByTestId('credits-dialog')
    act(() => w.turn(SMALL))
    expect(screen.getByTestId('credits-dialog')).toBe(dialog)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(document.activeElement).toBe(more())
  })
})
