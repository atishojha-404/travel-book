// @vitest-environment happy-dom
// The start card's "Open it read-only" link: the way in when the browser refuses a folder (an external drive, say).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('idb-keyval', () => ({
  createStore: () => ({}), keys: async () => [], getMany: async () => [], get: async () => undefined,
  set: async () => {}, del: async () => {}, delMany: async () => {}, entries: async () => [], values: async () => [],
}))
const { App } = await import('../../src/ui/App')
const folder = await import('../../src/platform/folder')
const project = await import('../../src/platform/project')

const LINK = "Can't choose your folder? Open it read-only"
type W = { showDirectoryPicker?: unknown }
const setPicker = (on: boolean) => { if (on) (window as W).showDirectoryPicker = vi.fn(async () => { throw new DOMException('x', 'AbortError') }); else delete (window as W).showDirectoryPicker }

// Every browser that shows the callout can open folders read-only; happy-dom does not say so.
if (!('webkitdirectory' in HTMLInputElement.prototype)) Object.defineProperty(HTMLInputElement.prototype, 'webkitdirectory', { value: false, writable: true, configurable: true })

beforeEach(() => setPicker(true))
afterEach(() => { cleanup(); vi.restoreAllMocks(); setPicker(false) })

describe('start card: open read-only', () => {
  it('offers the link under Open trip folder when the browser can write to folders', () => {
    render(<App />)
    expect(screen.getByRole('button', { name: 'Open trip folder' })).toBeTruthy()
    expect(screen.getByRole('button', { name: LINK })).toBeTruthy()
  })

  it('has no link in a browser without showDirectoryPicker (the callout already covers it)', () => {
    setPicker(false)
    render(<App />)
    expect(screen.queryByRole('button', { name: LINK })).toBeNull()
    expect(screen.getByText(/opens folders read-only/)).toBeTruthy()
  })

  it('uses the plain picker, not showDirectoryPicker, and shows no error when cancelled', async () => {
    const plain = vi.spyOn(folder, 'pickFolderReadOnly').mockRejectedValue(new DOMException('No folder chosen', 'AbortError'))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: LINK }))
    await waitFor(() => expect(plain).toHaveBeenCalledTimes(1))
    expect((window as W).showDirectoryPicker).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('Open trip folder still uses showDirectoryPicker', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Open trip folder' }))
    await waitFor(() => expect((window as W).showDirectoryPicker).toHaveBeenCalledTimes(1))
  })

  it('shows the Choose travelbook.json row under the link, and opening read-only uses the chosen file', async () => {
    const empty = { name: 'Trip', canWrite: false, async *list() {}, readText: async () => null, getFile: async () => null, writeFile: async () => {},
      listVersionFiles: async () => [], removeVersionFile: async () => {} } as unknown as import('../../src/platform/folder').TripFolder
    vi.spyOn(folder, 'pickFolderReadOnly').mockResolvedValue(empty)
    const read = vi.spyOn(project, 'readProjectText')
    render(<App />)
    const link = screen.getByRole('button', { name: LINK })
    const input = screen.getByTestId('project-input') as HTMLInputElement
    expect(screen.getByText('Choose travelbook.json')).toBeTruthy()
    expect(link.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const file = new File(['{"not":"a project"}'], 'travelbook.json', { type: 'application/json' })
    fireEvent.change(input, { target: { files: [file] } })
    await screen.findByText('Using travelbook.json.')
    fireEvent.click(link)
    await waitFor(() => expect(read).toHaveBeenCalledWith('{"not":"a project"}'))
  })
})
