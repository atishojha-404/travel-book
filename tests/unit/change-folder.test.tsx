// @vitest-environment happy-dom
// Change folder with a book open: the same two ways in as the start card, and the open book stays until a folder is picked.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('idb-keyval', () => ({
  createStore: () => ({}), keys: async () => [], getMany: async () => [], get: async () => undefined,
  set: async () => {}, del: async () => {}, delMany: async () => {}, entries: async () => [], values: async () => [],
}))
const { App } = await import('../../src/ui/App')
const folder = await import('../../src/platform/folder')
const project = await import('../../src/platform/project')
type TripFolder = import('../../src/platform/folder').TripFolder

const LINK = "Can't choose your folder? Open it read-only"
type W = { showDirectoryPicker?: unknown }
const trip = (name: string) => ({ name, canWrite: false, async *list() {}, readText: async () => null, getFile: async () => null, writeFile: async () => {},
  listVersionFiles: async () => [], removeVersionFile: async () => {} }) as unknown as TripFolder
const cancelled = () => new DOMException('No folder chosen', 'AbortError')

let picker: ReturnType<typeof vi.spyOn>, plain: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  ;(window as W).showDirectoryPicker = vi.fn()
  picker = vi.spyOn(folder, 'pickFolder').mockResolvedValue(trip('Goa'))
  plain = vi.spyOn(folder, 'pickFolderReadOnly').mockResolvedValue(trip('Leh'))
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); delete (window as W).showDirectoryPicker })

/** The app with the trip Goa open. */
async function openTrip() {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Open trip folder' }))
  const change = await screen.findByRole('button', { name: 'Change folder' })
  picker.mockClear()
  return change
}
const dialog = () => screen.getByRole('dialog', { name: 'Change folder' })

describe('Change folder', () => {
  it('asks how to open the folder when the browser can write to folders', async () => {
    fireEvent.click(await openTrip())
    expect(within(dialog()).getByRole('button', { name: 'Open trip folder' })).toBeTruthy()
    expect(within(dialog()).getByRole('button', { name: LINK })).toBeTruthy()
    expect(picker).not.toHaveBeenCalled()
    expect(plain).not.toHaveBeenCalled()
  })

  it('each choice calls its own picker within the click, and a picked folder replaces the book', async () => {
    fireEvent.click(await openTrip())
    fireEvent.click(within(dialog()).getByRole('button', { name: LINK }))
    expect(plain).toHaveBeenCalledTimes(1) // at once: the browser only allows a picker during the click
    expect(picker).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBeTruthy())

    fireEvent.click(await screen.findByRole('button', { name: 'Change folder' }))
    plain.mockClear()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Open trip folder' }))
    expect(picker).toHaveBeenCalledTimes(1)
    expect(plain).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('cancelling either picker keeps the open book, and the other choice is still there', async () => {
    const change = await openTrip()
    picker.mockRejectedValue(cancelled()); plain.mockRejectedValue(cancelled())
    fireEvent.click(change)
    for (const name of ['Open trip folder', LINK]) {
      await act(async () => { fireEvent.click(within(dialog()).getByRole('button', { name })) })
      expect(change.isConnected).toBe(true) // the same workspace, not a new one
      expect(within(dialog()).queryByRole('alert')).toBeNull()
    }
  })

  it('offers the travelbook.json row too, and opening a folder uses the chosen file', async () => {
    const change = await openTrip()
    const read = vi.spyOn(project, 'readProjectText')
    fireEvent.click(change)
    expect(within(dialog()).getByText('Choose travelbook.json')).toBeTruthy()
    const choose = () => fireEvent.change(within(dialog()).getByTestId('project-input'), { target: { files: [new File(['{"not":"a project"}'], 'travelbook.json')] } })
    choose()
    await within(dialog()).findByText('Using travelbook.json.')
    expect(change.isConnected).toBe(true)
    // Closing the dialog forgets it: it was chosen for the folder that was not opened.
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(change)
    expect(within(dialog()).queryByText('Using travelbook.json.')).toBeNull()
    choose()
    await within(dialog()).findByText('Using travelbook.json.')
    fireEvent.click(within(dialog()).getByRole('button', { name: LINK }))
    await waitFor(() => expect(read).toHaveBeenCalledWith('{"not":"a project"}'))
  })

  it('a travelbook.json still being read when the dialog is closed is not used later', async () => {
    const change = await openTrip()
    fireEvent.click(change)
    const file = new File(['{}'], 'late.json')
    let done!: (t: string) => void
    file.text = () => new Promise<string>((r) => { done = r })
    fireEvent.change(within(dialog()).getByTestId('project-input'), { target: { files: [file] } })
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
    await act(async () => { done('{}') })
    fireEvent.click(change)
    expect(within(dialog()).queryByText('Using late.json.')).toBeNull()
    expect(within(dialog()).getByText('Choose travelbook.json')).toBeTruthy()
  })

  it('of two files chosen quickly the last one counts, whichever is read first', async () => {
    fireEvent.click(await openTrip())
    const done: ((t: string) => void)[] = []
    for (const name of ['first.json', 'second.json']) {
      const file = new File(['{}'], name)
      file.text = () => new Promise<string>((r) => { done.push(r) })
      fireEvent.change(within(dialog()).getByTestId('project-input'), { target: { files: [file] } })
    }
    await act(async () => { done[1]('{}') })
    await act(async () => { done[0]('{}') })
    expect(within(dialog()).getByText('Using second.json.')).toBeTruthy()
  })

  it('says in the dialog why a picker failed', async () => {
    const change = await openTrip()
    picker.mockRejectedValue(new DOMException('refused', 'SecurityError'))
    fireEvent.click(change)
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Open trip folder' }))
    expect((await within(dialog()).findByRole('alert')).textContent).toContain('refused')
    expect(change.isConnected).toBe(true)
  })

  it('Escape closes the dialog and gives focus back to the button', async () => {
    const change = await openTrip()
    change.focus()
    fireEvent.click(change)
    fireEvent.keyDown(dialog(), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(change)
    expect(picker).not.toHaveBeenCalled()
  })

  it('opens the read-only picker straight away in a browser without folder write access', async () => {
    const change = await openTrip()
    delete (window as W).showDirectoryPicker
    fireEvent.click(change)
    expect(picker).toHaveBeenCalledTimes(1) // pickFolder falls back to the plain picker there
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
