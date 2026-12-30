// @vitest-environment happy-dom
// What comes first, and the way from the landing page into the app.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Entry } from '../../src/ui/Entry'
import type { First } from '../../src/ui/firstScreen'
import { Landing } from '../../src/ui/landing/Landing'
import { STEPS } from '../../src/ui/landing/steps'

const App = ({ onAbout }: { onAbout?(): void }) => <main data-testid="app"><h1>The app</h1><button onClick={onAbout}>About Travel Book</button></main>
const landing = () => screen.queryByTestId('landing'), app = () => screen.queryByTestId('app')
const make = () => screen.getAllByRole('button', { name: 'Make your book' })[0]
const settle = (ms = 0) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
beforeEach(() => { localStorage.clear(); location.hash = ''; vi.stubGlobal('requestIdleCallback', (f: () => void) => setTimeout(f)); vi.stubGlobal('scrollTo', () => {}) })
afterEach(cleanup)
const later = <T,>() => { let ok!: (v: T) => void, no!: (e: unknown) => void; const p = new Promise<T>((a, b) => { ok = a; no = b }); return { p, ok, no } }

describe('Entry', () => {
  it('shows nothing until it is known who comes', async () => {
    const who = later<First>(), { container } = render(<Entry first={() => who.p} load={async () => App} />)
    await settle(); expect(container.textContent).toBe('')
    await act(async () => { who.ok('start') }); await settle()
    expect([!!app(), !!landing()]).toEqual([true, false])
  })
  it('takes #start out of the address, and adds no step back', async () => {
    location.hash = '#start'; const before = history.length
    render(<Entry load={async () => App} />); await settle()
    expect([location.hash, history.length - before, !!app()]).toEqual(['', 0, true])
  })
  it('goes from the landing page into the app and back', async () => {
    render(<Entry first={() => 'landing'} load={async () => App} />); await settle(10)
    fireEvent.click(make()); await settle()
    expect([!!app(), !!landing(), localStorage.getItem('travel-book-started')]).toEqual([true, false, '1'])
    expect(document.activeElement?.textContent).toBe('The app')
    fireEvent.click(screen.getByRole('button', { name: 'About Travel Book' }))
    expect(landing()).toBeTruthy()
    expect(document.activeElement?.textContent).toBe('Your trip, as a real book')
    expect(localStorage.getItem('travel-book-started')).toBe('1')
  })
  it('needs one press, also before the app has come', async () => {
    const part = later<typeof App>()
    render(<Entry first={() => 'landing'} load={() => part.p} />); await settle(10)
    fireEvent.click(make())
    const waiting = screen.getAllByRole('button', { name: 'Opening…' })
    expect(waiting[0].getAttribute('aria-busy')).toBe('true')
    await act(async () => { part.ok(App) })
    expect(app()).toBeTruthy()
  })
  it.each<First>(['landing', 'start'])('says so when the app does not come, and tries again (%s)', async (first) => {
    const reload = vi.fn()
    render(<Entry first={() => first} load={async () => { throw new Error('Failed to fetch') }} reload={reload} reach={async () => true} />); await settle(10)
    if (first === 'landing') { expect(screen.queryByRole('alert')).toBeNull(); fireEvent.click(make()) }
    await settle()
    expect(screen.getByRole('alert').textContent).toContain('The app could not be loaded. Check your internet connection, then try again.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' })); await settle()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('Entry, when the app does not come at once', () => {
  it('asks again at the press when the quiet try before it failed', async () => {
    let tries = 0
    render(<Entry first={() => 'landing'} load={async () => { if (!tries++) throw new Error('Failed to fetch'); return App }} />); await settle(10)
    expect([tries, screen.queryByRole('alert')]).toEqual([1, null])
    fireEvent.click(make()); expect(screen.queryByRole('alert')).toBeNull(); await settle()
    expect([tries, !!app()]).toEqual([2, true])
  })
  it('keeps its buttons alive after a failure', async () => {
    let on = false
    render(<Entry first={() => 'landing'} load={async () => { if (!on) throw new Error('Failed to fetch'); return App }} />); await settle(10)
    fireEvent.click(make()); await settle(); expect(screen.getByRole('alert')).toBeTruthy()
    on = true; fireEvent.click(make()); await settle()
    expect(app()).toBeTruthy()
  })
  it.each<First>(['landing', 'start'])('tries again in place while the site is out of reach, and the button keeps its place (%s)', async (first) => {
    const reload = vi.fn(); let on = false
    render(<Entry first={() => first} load={async () => { if (!on) throw new Error('Failed to fetch'); return App }} reload={reload} reach={async () => { await new Promise((r) => setTimeout(r, 20)); return false }} />); await settle(10)
    if (first === 'landing') { fireEvent.click(make()); await settle() }
    const again = screen.getByRole('button', { name: 'Try again' }); again.focus(); fireEvent.click(again)
    expect([again.isConnected, again.getAttribute('aria-busy')]).toEqual([true, 'true'])
    await settle(40); expect([document.activeElement === again, again.getAttribute('aria-busy')]).toEqual([true, 'false'])
    on = true; fireEvent.click(again); await settle(40)
    expect([reload.mock.calls.length, !!app()]).toEqual([0, true])
  })
  it('says that it is opening when that takes a while, but not at once', async () => {
    vi.useFakeTimers()
    try {
      render(<Entry first={() => 'start'} load={() => new Promise(() => {})} />)
      expect(screen.queryByRole('status')?.textContent ?? '').toBe('')
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(screen.getByRole('status').textContent).toBe('Opening…')
    } finally { vi.useRealTimers() }
  })
  it('goes to the app when #start is added to the address of an open page', async () => {
    render(<Entry first={() => 'landing'} load={async () => App} />); await settle(10); expect(landing()).toBeTruthy()
    location.hash = '#start'; act(() => { window.dispatchEvent(new Event('hashchange')) }); await settle()
    expect([!!app(), location.hash]).toEqual([true, ''])
  })
})

describe('the landing page', () => {
  const show = (website: string | null) => render(<Landing onStart={() => {}} starting={false} failed={null} onRetry={() => {}} author={{ name: 'Atish Ojha', website }} />)
  it('links the name to the website of who made it, in a new tab', () => {
    render(<Landing onStart={() => {}} starting={false} failed={null} onRetry={() => {}} />)
    const link = screen.getByRole('link', { name: 'Atish Ojha' })
    expect([link.getAttribute('href'), link.getAttribute('target')]).toEqual(['https://www.ojhaatish.com.np/', '_blank'])
  })
  it('has its words as headings and paragraphs, in order', () => {
    show(null)
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Your trip, as a real book', ...STEPS.map((s) => s.title), 'Your next book starts with one trip'])
    for (const s of STEPS) expect(screen.getByText(s.text).tagName).toBe('P')
    expect(screen.getByText(/Your photos never leave your device/)).toBeTruthy()
  })
  it('names who made it, with a link only where there is an address', () => {
    show(null)
    expect(screen.getByText('Designed and developed by Atish Ojha')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
    cleanup(); show('https://example.com')
    const a = screen.getByRole('link', { name: 'Atish Ojha' })
    expect([a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')]).toEqual(['https://example.com', '_blank', 'noopener noreferrer'])
  })
})
