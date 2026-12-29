// @vitest-environment happy-dom
// A running export is not ended without asking: by leaving the book, or by a step back to before it had pages.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
/** The exports under way: each hangs in loading its part of the app, until it is ended. */
const running = vi.hoisted(() => [] as { signal: AbortSignal; fail(e: Error): void }[])
vi.mock('../../src/platform/latePart', async (real) => ({ ...(await real<object>()), loadPart: (_p: unknown, _n: string, signal: AbortSignal) => new Promise((_, no) => {
  running.push({ signal, fail: no })
  signal.addEventListener('abort', () => no(new DOMException('', 'AbortError')))
}) }))
import { newBook, type Page } from '../../src/core/model'
import { setPrinter } from '../../src/core/printerChoice'
import { PRINTERS } from '../../src/core/printers'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import { BookProvider, useBook } from '../../src/ui/useBook'
import { ExportScreen } from '../../src/ui/ExportScreen'
import { Workspace } from '../../src/ui/Workspace'

beforeEach(() => { running.length = 0; vi.stubGlobal('fetch', async () => new Response('[]')) })
afterEach(() => cleanup())
const pages: Page[] = (['cover', 'crew', 'dedication', 'back'] as const).map((kind) => ({ id: kind, kind, background: 'lined', elements: [] }))
const assets = { photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }
const button = (name: string) => screen.getByRole('button', { name })
const KINDS = ['Export PDFs', 'Make booklet', 'Make test sheet', 'Make flipbook', 'Make spread images']

function setup({ device = false, size = 'wide' as Arrangement['size'] } = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const onChangeFolder = vi.fn(), onStart = vi.fn()
  render(
    <ArrangementContext.Provider value={{ size, sideways: true }}>
      <BookProvider initial={{ ...newBook('Goa', ''), pages: [] }} folderKey="k" save={async () => {}} keep={async () => ({ stored: true })} newestVersionAt={async () => null}>
        <Probe />
        <Workspace assets={assets} items={[]} videos={[]} features={new Map()} phase="done" autoPick={false} onChangeFolder={onChangeFolder} onStart={device ? undefined : onStart}
          status={null} folder={{ name: 'Goa', canWrite: false, ...(device ? { device: 'id' } : {}) } as never} folderKey="" />
      </BookProvider>
    </ArrangementContext.Provider>,
  )
  act(() => api.apply((b) => ({ ...b, pages })))
  return { api: () => api, onChangeFolder, onStart }
}
const run = async (kind: string) => { fireEvent.click(button('Export')); fireEvent.click(button(kind)); await waitFor(() => expect(running).toHaveLength(1)) }
const asked = () => screen.queryByRole('alertdialog')

describe('leaving a book while an export runs', () => {
  for (const kind of KINDS) {
    it(`asks first: ${kind}`, async () => {
      const w = setup({ device: true })
      await run(kind)
      fireEvent.click(button('Edit')) // it goes on behind another step
      expect(running[0].signal.aborted).toBe(false)
      const way = button('Your trips'); fireEvent.click(way)
      expect(asked()!.textContent).toMatch(/still being made.*Your book is kept/)
      expect(document.activeElement!.textContent).toBe('Stay')
      fireEvent.click(button('Stay'))
      expect(asked()).toBeNull(); expect(document.activeElement).toBe(way)
      expect(w.onChangeFolder).not.toHaveBeenCalled(); expect(running[0].signal.aborted).toBe(false)
      fireEvent.click(way); fireEvent.click(within(asked()!).getByRole('button', { name: 'Leave and stop it' }))
      await waitFor(() => expect(w.onChangeFolder).toHaveBeenCalledTimes(1))
      expect(asked()).toBeNull()
    })
  }
  it('asks for another folder too, and goes there straight from the press, as browsers want', async () => {
    const w = setup()
    await run('Export PDFs')
    fireEvent.click(button('Change folder'))
    expect(w.onChangeFolder).not.toHaveBeenCalled(); expect(asked()!.textContent).toContain('Opening another folder stops that')
    w.onChangeFolder.mockImplementation(() => { expect(document.activeElement).toBe(button('Change folder')) }) // what gets the focus back
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Change folder' }))
    expect(w.onChangeFolder).toHaveBeenCalledTimes(1)
  })
  it('and for the start screen, and from the menu of a phone', async () => {
    const w = setup({ size: 'medium' })
    await run('Export PDFs')
    fireEvent.click(button('More options')); fireEvent.click(screen.getByRole('menuitem', { name: 'Start screen' }))
    expect(w.onStart).not.toHaveBeenCalled()
    fireEvent.click(button('Stay')); expect(document.activeElement).toBe(button('More options'))
    fireEvent.click(button('More options')); fireEvent.click(screen.getByRole('menuitem', { name: 'Start screen' }))
    fireEvent.click(button('Leave and stop it')); await waitFor(() => expect(w.onStart).toHaveBeenCalledTimes(1))
  })
  it('says so should it end while the question is open', async () => {
    setup({ device: true })
    await run('Export PDFs'); fireEvent.click(button('Your trips'))
    await act(async () => { running[0].fail(new Error('x')); await new Promise((ok) => setTimeout(ok, 20)) })
    await waitFor(() => expect(asked()!.textContent).toContain('no longer running'))
    expect(asked()!.textContent).not.toContain('still being made')
  })
  it('asks nothing when none runs, or it was cancelled', async () => {
    const w = setup()
    fireEvent.click(button('Change folder')); expect(w.onChangeFolder).toHaveBeenCalledTimes(1)
    await run('Export PDFs'); fireEvent.click(button('Cancel')); await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull())
    await act(async () => {}) // the workspace is told a moment after
    fireEvent.click(button('Change folder')); expect(w.onChangeFolder).toHaveBeenCalledTimes(2)
    expect(asked()).toBeNull()
  })
})

it('a step back to before the pages, or a version without any, does not end an export', async () => {
  for (const [kind, printer] of [['Make booklet', null], ['Export PDFs', null], ...PRINTERS.map((p) => ['Export PDFs', p.id] as const)] as const) {
    const w = setup()
    act(() => w.api().rewriteQuiet(setPrinter(printer)))
    await run(kind)
    act(() => w.api().undo())
    expect(screen.getByTestId('pick-screen')).toBeTruthy()
    expect(running[0].signal.aborted).toBe(false)
    act(() => w.api().redo()); fireEvent.click(button('Export'))
    fireEvent.click(button('Cancel')); expect(running[0].signal.aborted).toBe(true)
    cleanup(); running.length = 0
  }
})

it('how an export ended is still there after its pages were undone and came back', async () => {
  const w = setup()
  await run('Export PDFs'); act(() => w.api().undo())
  await act(async () => { running[0].fail(new Error('out of paper')); await new Promise((ok) => setTimeout(ok, 20)) })
  act(() => w.api().redo()); fireEvent.click(button('Export'))
  expect(screen.getByTestId('export-status').textContent).toContain('out of paper')
})

it('the book is not saved into the folder without its pages when they were undone meanwhile', async () => {
  const persist = vi.fn(async () => 'folder' as const)
  let end!: (r: never) => void, api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const one = () => new Promise<never>((ok) => { end = ok })
  const result = { files: [], missing: [], missingStickers: [], missingLetters: [], target: 'folder', ms: 1 } as never
  render(<BookProvider initial={{ ...newBook('Goa', ''), pages: [] }} folderKey="" save={async () => {}} persist={persist}>
    <Probe /><ExportScreen items={[]} folder={null} folderKey="" run={one} /></BookProvider>)
  act(() => api.apply((b) => ({ ...b, pages })))
  fireEvent.click(button('Export PDFs')); act(() => api.undo()); await act(async () => end(result))
  expect(persist).not.toHaveBeenCalled()
  act(() => api.redo()); fireEvent.click(button('Export PDFs')); await act(async () => end(result))
  expect(persist).toHaveBeenCalledTimes(1)
})
