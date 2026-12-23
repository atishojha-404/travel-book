// @vitest-environment happy-dom
// Installing the app: offered where a browser can, explained where the person has to, and nowhere else; and what an
// installed app, in a window without a browser's buttons, needs of its own.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook } from '../../src/core/model'
import { createInstall, type InstallOptions } from '../../src/offline/install'
import type { AssetSource } from '../../src/ui/assets'
import { InstallOffer } from '../../src/ui/InstallOffer'
import { ResumePrompt } from '../../src/ui/ResumePrompt'
import { BookProvider } from '../../src/ui/useBook'
import { Workspace } from '../../src/ui/Workspace'

beforeEach(() => { vi.stubGlobal('fetch', async () => new Response('[]')) })
afterEach(() => cleanup())

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'
const make = (o: Partial<InstallOptions> = {}) => createInstall({ events: new EventTarget(), offers: true, userAgent: 'Chrome', touchPoints: 0, standalone: false, ...o })
/** What Chrome sends when the app can be installed. */
function chance(outcome: 'accepted' | 'dismissed') {
  return Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: vi.fn(async () => {}), userChoice: Promise.resolve({ outcome }) })
}

describe('whether it can be installed', () => {
  it('waits for the browser to offer it, and keeps the browser from asking by itself', async () => {
    const events = new EventTarget(), i = make({ events }); expect(i.state()).toBe('maybe')
    const e = chance('accepted'); events.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true); expect(e.prompt).not.toHaveBeenCalled(); expect(i.state()).toBe('button')
    await i.install(); expect(e.prompt).toHaveBeenCalledOnce(); expect(i.state()).toBe('maybe')
    events.dispatchEvent(chance('dismissed')); events.dispatchEvent(new Event('appinstalled')); expect(i.state()).toBe('maybe')
  })
  it('is for the person to do on an iPhone or iPad, which calls itself a Mac', () => {
    expect(make({ offers: false, userAgent: IPHONE }).state()).toBe('hint')
    expect(make({ offers: false, userAgent: MAC, touchPoints: 5 }).state()).toBe('hint')
    expect(make({ offers: false, userAgent: MAC }).state()).toBe('no')
  })
  it('is no question in the installed app, nor in a browser that can\'t', () => {
    expect(make({ standalone: true }).state()).toBe('no')
    expect(make({ standalone: true, offers: false, userAgent: IPHONE }).state()).toBe('no')
    expect(make({ offers: false, userAgent: 'Firefox' }).state()).toBe('no')
  })
})

describe('the offer on the start screen', () => {
  it('is a button that installs', async () => {
    const events = new EventTarget(), i = make({ events })
    render(<InstallOffer install={i} trips={0} />); expect(screen.queryByRole('button')).toBeNull()
    const e = chance('accepted'); act(() => { events.dispatchEvent(e) })
    fireEvent.click(screen.getByRole('button', { name: 'Install app' })); await waitFor(() => expect(e.prompt).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull())
  })
  it('on an iPhone says how, and what becomes of trips already here', () => {
    const i = make({ offers: false, userAgent: IPHONE })
    const { container, rerender } = render(<InstallOffer install={i} trips={0} />)
    expect(container.textContent).toBe('To install: Share, then Add to Home Screen.')
    rerender(<InstallOffer install={i} trips={2} />)
    expect(container.textContent).toContain('keeps its own trips, and won\'t show those you have here')
    expect(container.textContent).toContain('press Save in each')
  })
  it('is nothing at all elsewhere', () => {
    expect(render(<InstallOffer install={make({ standalone: true })} trips={2} />).container.innerHTML).toBe('')
  })
})

describe('in its own window', () => {
  const assets: AssetSource = { photoUrl: async () => null as never, userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }
  const show = (onStart?: () => void, save = async () => {}) => render(
    <BookProvider initial={newBook('Goa', 'A')} folderKey="k" save={save} newestVersionAt={async () => null}>
      <Workspace assets={assets} items={[]} videos={[]} features={new Map()} phase="done" autoPick={false} onChangeFolder={() => {}} onStart={onStart} status={null} folder={{ name: 'Goa trip', canWrite: true } as never} folderKey="k" />
    </BookProvider>)
  it('there is a way back to the start screen from a folder', async () => {
    const onStart = vi.fn(); show(onStart)
    fireEvent.click(screen.getByRole('button', { name: 'Start screen' })); await waitFor(() => expect(onStart).toHaveBeenCalledOnce())
    cleanup(); show(); expect(screen.queryByRole('button', { name: 'Start screen' })).toBeNull()
  })
  it('and from the question which book to open', () => {
    const onBack = vi.fn(); render(<ResumePrompt tripName="Goa" onContinue={() => {}} onStartFresh={() => {}} onBack={onBack} />)
    fireEvent.click(screen.getByRole('button', { name: 'Back to the start screen' })); expect(onBack).toHaveBeenCalledOnce()
  })
})

describe('the manifest', () => {
  const m = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as { name: string; start_url: string; scope: string; id?: string; display: string; background_color: string; icons: { src: string; sizes: string; type: string; purpose?: string }[] }
  it('opens where the app is, wherever that is, in its own window', () => {
    expect(m).toMatchObject({ name: 'Travel Book', start_url: './', scope: './', display: 'standalone' })
    // An id is read from the root of the address, where other sites live too; without one it is the start page.
    expect(m.id).toBeUndefined()
  })
  it('has the icons it says, in their sizes', async () => {
    expect(m.icons.map((i) => [i.sizes, i.purpose ?? 'any'])).toEqual([['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable']])
    for (const i of m.icons) { const { width, height, format } = await sharp(`public/${i.src}`).metadata(); expect(`${width}x${height} ${format}`).toBe(`${i.sizes} png`) }
  })
  it('those a system cuts to shape are filled to the edge, with the mark well inside', async () => {
    for (const f of ['icon-maskable-512.png', 'apple-touch-icon.png']) {
      const { data, info } = await sharp(`public/${f}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)]
      const ground = at(0, 0); expect(ground[3]).toBe(255)
      for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
        // A mask may leave no more than a circle of 80 %.
        if (Math.hypot(x + 0.5 - info.width / 2, y + 0.5 - info.height / 2) > info.width * 0.4) { if (at(x, y).join() !== ground.join()) throw new Error(`${f}: the mark reaches ${x},${y}`) }
      }
    }
    expect((await sharp('public/apple-touch-icon.png').metadata()).width).toBe(180)
  })
})
