// @vitest-environment happy-dom
// Going through the photos one by one, on the Pick screen: by button, key and finger, there and back.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decidePhotos } from '../../src/core/choose'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { datedItems } from '../../src/core/photoDates'
import type { Features } from '../../src/core/score'
import { AssetContext, type AssetSource } from '../../src/ui/assets'
import { SEEN_MS } from '../../src/ui/ChooseView'
import { PickScreen } from '../../src/ui/PickScreen'
import { UndoRedo } from '../../src/ui/UndoRedo'
import { BookProvider, useBook } from '../../src/ui/useBook'

let now = 0
beforeEach(() => {
  now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('Image', class { onload?: () => void; naturalWidth = 400; naturalHeight = 300; set src(_: string) { queueMicrotask(() => this.onload?.()) } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const p2 = (n: number) => String(n).padStart(2, '0')
const item = (id: string, day: number, min: number, extra: Partial<MediaItem> = {}): MediaItem =>
  ({ id, relPath: id, size: 1, kind: 'jpg', takenAt: `2024-11-${p2(day)}T10:${p2(min)}:00`, camera: 'c', orientation: 1, width: 400, height: 300, ...extra })
const hash = (i: number) => BigInt.asUintN(64, BigInt(i + 1) * 0x9e3779b97f4a7c15n).toString(16).padStart(16, '0')
const feat = (i: number, extra: Partial<Features> = {}): Features => ({ sharpness: 2000, meanLuma: 128, clipped: 0, isScreenshot: false, dhash: hash(i), ...extra })

// Day 1: a, three alike (y2 the best), b. Day 2: c, d, a dark one and a screenshot.
const small = [item('a.jpg', 5, 0), item('y1.jpg', 5, 5), item('y2.jpg', 5, 6), item('y3.jpg', 5, 7), item('b.jpg', 5, 30), item('c.jpg', 6, 0), item('d.jpg', 6, 20), item('dark.jpg', 6, 30), item('shot.jpg', 6, 40)]
const smallFeats = new Map<string, Features>([
  ['a.jpg', feat(0)], ['y1.jpg', feat(1, { sharpness: 700 })], ['y2.jpg', feat(1)], ['y3.jpg', feat(1, { sharpness: 900 })], ['b.jpg', feat(2)], ['c.jpg', feat(3)], ['d.jpg', feat(4)],
  ['dark.jpg', feat(5, { meanLuma: 20 })], ['shot.jpg', feat(6, { isScreenshot: true })],
])
// 30 unlike photos on three days.
const many = Array.from({ length: 30 }, (_, i) => item(`m${p2(i)}.jpg`, 5 + Math.floor(i / 10), i % 10))
const manyFeats = new Map(many.map((it, i) => [it.id, feat(i)]))

function setup(o: { items?: MediaItem[]; feats?: Map<string, Features>; book?: Partial<Book>; missing?: string[]; busy?: boolean; hasPages?: boolean } = {}) {
  const items = o.items ?? small, missing = o.missing ?? []
  const book: Book = { ...newBook('T', 'A'), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), ...o.book }
  const assets: AssetSource = { photoUrl: async (id) => (missing.includes(id) ? null : `test:${id}`), userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const onBuild = vi.fn()
  render(
    <AssetContext.Provider value={assets}>
      <BookProvider initial={book} folderKey="k" save={async () => {}} newestVersionAt={async () => null}>
        <Probe /><UndoRedo />
        <PickScreen items={items} videos={[]} features={o.feats ?? smallFeats} perDay={8} onPerDay={() => {}} onBuild={onBuild} onTrim={() => {}} hasPages={!!o.hasPages} busy={!!o.busy} />
      </BookProvider>
    </AssetContext.Provider>,
  )
  return { api: () => api, onBuild, start: book }
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)) })
const dialog = () => screen.getByRole('dialog', { name: /./ })
const button = (name: string | RegExp) => within(dialog()).getByRole('button', { name })
/** Everything on screen has been drawn, and looked at for a moment. */
async function look() {
  await settle()
  for (const img of Array.from(dialog().querySelectorAll('img[data-shot]'))) fireEvent.load(img)
  now += SEEN_MS + 1
}
const shown = () => Array.from(dialog().querySelectorAll('.tb-choose__shot')).map((e) => e.getAttribute('data-photo'))
/** As a person does, a moment after the button came. */
const press = async (name: string | RegExp) => { now += SEEN_MS + 1; fireEvent.click(button(name)); await settle() }
const key = (k: string, extra = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k, bubbles: true, ...extra })
const decided = (b: Book) => Object.fromEntries(b.photos.filter((p) => p.decided).map((p) => [p.id, b.picks.includes(p.id)]))
const open = () => screen.getByRole('button', { name: /^(Go through photos one by one|Go on choosing|Look again at your choices)/ })
async function begin(goal?: number) {
  fireEvent.click(open()); await settle()
  if (goal !== undefined) fireEvent.change(within(dialog()).getByRole('spinbutton'), { target: { value: String(goal) } })
  await press('Start')
  await look()
}

describe('how many photos', () => {
  it('is asked first, from what the app picked, and says what it means a day', async () => {
    const s = setup({ items: many, feats: manyFeats, book: { picks: many.slice(0, 12).map((i) => i.id) } })
    fireEvent.click(open()); await settle()
    const field = within(dialog()).getByRole<HTMLInputElement>('spinbutton', { name: 'How many photos do you want?' })
    expect(field.value).toBe('12')
    expect(dialog().textContent).toContain('about 4 a day')
    fireEvent.change(field, { target: { value: '24' } })
    expect(dialog().textContent).toContain('about 8 a day')
    fireEvent.change(field, { target: { value: '9' } })
    expect(within(dialog()).getByRole('alert').textContent).toBe('Choose a number from 10 to 500.')
    await press('Start')
    expect(s.api().book).toBe(s.start)
    fireEvent.change(field, { target: { value: '24' } })
    await press('Start')
    expect(s.api().book.choosing).toEqual({ goal: 24 })
    expect(s.api().canUndo).toBe(false)
    expect(dialog().textContent).toContain('0 of 24 kept')
    await press(/^0 of 24 kept/)
    fireEvent.change(within(dialog()).getByRole('spinbutton'), { target: { value: '30' } })
    await press('Use this number')
    expect(s.api().book.choosing).toEqual({ goal: 30 })
    expect(shown()).toEqual(['m00.jpg'])
  })
  it('opening and closing it changes nothing', async () => {
    const s = setup()
    fireEvent.click(open()); await settle()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(open())
    expect(s.api().book).toBe(s.start)
  })
  it('waits for the photos to be read', () => {
    setup({ busy: true })
    expect((open() as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('one photo after another', () => {
  it('says whose a photo is', async () => {
    const his = (id: string, k: number, min: number) => ({ it: item(id, 5, min), f: feat(k) })
    const all = [his('Ravi/a.jpg', 0, 0), his('Ravi/y1.jpg', 1, 5), his('y2.jpg', 1, 6)]
    setup({ items: all.map((x) => x.it), feats: new Map(all.map((x) => [x.it.id, x.f])), book: { folders: [{ path: 'Ravi/', name: 'Ravi' }] } })
    await begin(10)
    expect(document.querySelector('.tb-choose__tag--who')!.textContent).toBe('Ravi')
    expect(dialog().textContent).toContain('Photo a.jpg, day 1, 5 Nov. From Ravi.')
    await press('Keep'); await look()
    expect(within(dialog()).getByRole('button', { name: 'y1.jpg, from Ravi, 1 of 2' })).toBeTruthy()
    expect(within(dialog()).getByRole('button', { name: 'y2.jpg, 2 of 2' })).toBeTruthy()
  })
  it('keeps and skips, says how far, and carries on where one left off', async () => {
    const s = setup({ book: { picks: ['a.jpg', 'c.jpg'] } })
    await begin(10)
    expect(shown()).toEqual(['a.jpg'])
    expect(within(dialog()).getByRole('heading').textContent).toBe('Day 1 · 5 Nov')
    expect(dialog().textContent).toContain('Suggested')
    expect(dialog().textContent).toContain('9 left')
    expect(dialog().textContent).toContain('Day 1: 0 kept, about 5 fits your goal')
    await press('Keep')
    expect(decided(s.api().book)).toEqual({ 'a.jpg': true })
    expect(dialog().textContent).toContain('1 of 10 kept')
    await look(); await press('Skip all')
    await look()
    expect(shown()).toEqual(['b.jpg'])
    expect(dialog().textContent).not.toContain('Suggested')
    await press('Skip')
    expect(decided(s.api().book)).toEqual({ 'a.jpg': true, 'y1.jpg': false, 'y2.jpg': false, 'y3.jpg': false, 'b.jpg': false })
    expect(s.api().book.picks).toEqual(['a.jpg', 'c.jpg'])
    await press(/^Close/)
    expect(open().textContent).toBe('Go on choosing (4 left)')
    fireEvent.click(open()); await look()
    expect(shown()).toEqual(['c.jpg'])
  })
  it('by keyboard: arrows, letters, and back', async () => {
    const s = setup()
    await begin(10)
    key('ArrowRight'); await look()
    expect(shown()).toEqual(['y1.jpg', 'y2.jpg', 'y3.jpg'])
    key('s'); await look()
    key('K'); await look()
    key('ArrowLeft'); await look()
    expect(decided(s.api().book)).toEqual({ 'a.jpg': true, 'y1.jpg': false, 'y2.jpg': false, 'y3.jpg': false, 'b.jpg': true, 'c.jpg': false })
    key('Backspace'); await look()
    expect(shown()).toEqual(['c.jpg'])
    key('z', { ctrlKey: true }); await look()
    expect(shown()).toEqual(['b.jpg'])
    expect(decided(s.api().book)).not.toHaveProperty(['b.jpg'])
    // Alt with an arrow is the browser's own way back.
    key('ArrowLeft', { altKey: true }); key('ArrowRight', { ctrlKey: true })
    expect(shown()).toEqual(['b.jpg'])
  })
  it('never decides a photo that hasn\'t been seen', async () => {
    const s = setup({ items: many, feats: manyFeats })
    await begin(10)
    fireEvent.click(button('Keep')); fireEvent.click(button('Keep')); key('ArrowRight')
    expect(Object.keys(decided(s.api().book))).toEqual(['m00.jpg'])
    await settle() // the next is there, but not drawn yet
    now += 5000
    fireEvent.click(button('Skip')); key('s')
    expect(Object.keys(decided(s.api().book))).toEqual(['m00.jpg'])
    for (const img of Array.from(dialog().querySelectorAll('img[data-shot]'))) fireEvent.load(img)
    now += SEEN_MS - 50
    fireEvent.click(button('Skip'))
    expect(Object.keys(decided(s.api().book))).toEqual(['m00.jpg'])
    now += 100
    key('s', { repeat: true })
    expect(Object.keys(decided(s.api().book))).toEqual(['m00.jpg'])
    fireEvent.click(button('Skip'))
    expect(decided(s.api().book)).toEqual({ 'm00.jpg': true, 'm01.jpg': false })
    // A key held down on the button presses it again and again.
    button('Keep').focus()
    expect(fireEvent.keyDown(button('Keep'), { key: 'Enter', repeat: true })).toBe(false)
  })
  it('one that can\'t be read shows its name, and is decided like any other', async () => {
    const s = setup({ missing: ['a.jpg'] })
    await begin(10)
    expect(dialog().querySelector('[data-photo="a.jpg"]')!.textContent).toContain('a.jpg')
    await press('Keep')
    expect(decided(s.api().book)).toEqual({ 'a.jpg': true })
  })
  it('a date from the file name is marked', async () => {
    const wa = item('IMG-20241105-WA0001.jpg', 5, 0, { takenAt: null, dated: { day: '2024-11-05', from: 'name' }, nameDay: '2024-11-05', nameCounts: true })
    setup({ items: [wa, ...small], feats: new Map([...smallFeats, [wa.id, feat(20)]]) })
    await begin(10); await press('Skip'); await look(); await press('Skip all'); await look(); await press('Skip'); await look()
    expect(shown()).toEqual([wa.id])
    expect(dialog().textContent).toContain('Date from the file name')
  })
  it('tells a screen reader what was done, how far one is, and what comes', async () => {
    setup()
    await begin(10)
    await press('Keep')
    const said = within(dialog()).getByRole('status').textContent
    expect(said).toMatch(/^Kept\. 1 of 10 kept, 8 left\. 3 alike photos, day 1, 5 Nov/)
    await look(); await press('Undo last')
    expect(within(dialog()).getByRole('status').textContent).toMatch(/^Taken back\. 0 of 10 kept, 9 left\. Photo a\.jpg, day 1, 5 Nov/)
  })
})

describe('alike photos', () => {
  const chosen = () => within(dialog()).getAllByRole('button', { pressed: true }).map((b) => b.getAttribute('data-photo'))
  it('come together with the best one chosen, and any number can be', async () => {
    const s = setup()
    await begin(10); await press('Keep'); await look()
    expect(dialog().textContent).toContain('These 3 look alike. Keep the best?')
    expect(chosen()).toEqual(['y2.jpg'])
    key('1')
    expect(chosen()).toEqual(['y1.jpg', 'y2.jpg'])
    expect(button('Keep 2')).toBeTruthy()
    key('1'); key('2'); key('3'); key('9')
    expect(chosen()).toEqual(['y3.jpg'])
    fireEvent.click(within(dialog()).getByRole('button', { name: /^y1\.jpg/ }))
    fireEvent.click(within(dialog()).getByRole('button', { name: /^y3\.jpg/ }))
    within(dialog()).getByRole('button', { name: /^y3\.jpg/ }).focus() // as a mouse leaves it
    key('Enter')
    expect(decided(s.api().book)).toEqual({ 'a.jpg': true, 'y1.jpg': true, 'y2.jpg': false, 'y3.jpg': false })
    // One step back for all three, with what was chosen.
    await look(); await press('Undo last'); await look()
    expect(decided(s.api().book)).toEqual({ 'a.jpg': true })
    expect(chosen()).toEqual(['y1.jpg'])
  })
  it('says so when the date of some is from their file names', async () => {
    const sent = [1, 2].map((n) => item(`IMG-20241105-WA000${n}.jpg`, 5, 0, { takenAt: null, dated: { day: '2024-11-05', from: 'name' }, nameDay: '2024-11-05', nameCounts: true }))
    setup({ items: [...sent, small[5]], feats: new Map([[sent[0].id, feat(20)], [sent[1].id, feat(20)], ['c.jpg', feat(3)]]) })
    await begin(10)
    expect(shown()).toHaveLength(2)
    expect(dialog().textContent).toContain('Date from the file name')
  })
  it('with none chosen there is nothing to keep', async () => {
    const s = setup()
    await begin(10); await press('Keep'); await look()
    key('2')
    expect(button('Keep none').getAttribute('aria-disabled')).toBe('true')
    await press('Keep none'); key('Enter')
    expect(Object.keys(decided(s.api().book))).toEqual(['a.jpg'])
  })
  it('one is shown large and closed again', async () => {
    const s = setup()
    await begin(10); await press('Keep'); await look()
    await press('Show y3.jpg large')
    expect(shown()).toContain('y3.jpg')
    expect(button('Back to all 3')).toBeTruthy()
    key('ArrowRight')
    expect(Object.keys(decided(s.api().book))).toEqual(['a.jpg'])
    await press('Choose this one')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(chosen()).toEqual(['y2.jpg', 'y3.jpg'])
  })
})

describe('undo last', () => {
  it('goes back through this visit only', async () => {
    const s = setup({ items: many, feats: manyFeats })
    await begin(10)
    expect(button('Undo last').getAttribute('aria-disabled')).toBe('true')
    await press('Keep'); await look(); await press('Skip')
    await press(/^Close/)
    fireEvent.click(open()); await look()
    expect(button('Undo last').getAttribute('aria-disabled')).toBe('true')
    await press('Undo last'); key('Backspace')
    expect(decided(s.api().book)).toEqual({ 'm00.jpg': true, 'm01.jpg': false })
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true }) // nor does the app's own undo act behind it
    expect(decided(s.api().book)).toEqual({ 'm00.jpg': true, 'm01.jpg': false })
    await press(/^Close/)
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(decided(s.api().book)).toEqual({ 'm00.jpg': true })
  })
})

describe('the poor ones', () => {
  async function toPoor() { await begin(10); for (let i = 0; i < 5; i++) { await press(/^Skip/); await look() } }
  it('come last, and can be left out as a whole', async () => {
    const s = setup()
    await toPoor()
    expect(dialog().textContent).toContain('2 dark, small or screenshot photos')
    await press('Leave them out')
    expect(decided(s.api().book)).toMatchObject({ 'dark.jpg': false, 'shot.jpg': false })
    expect(within(dialog()).getByRole('heading').textContent).toBe('You have gone through all your photos')
    await press('Undo last')
    expect(decided(s.api().book)).not.toHaveProperty(['dark.jpg'])
    await press('Look at them'); await look()
    expect(shown()).toEqual(['dark.jpg'])
  })
})

describe('the goal', () => {
  const picks = ['m15.jpg', 'm25.jpg', 'm28.jpg']
  const others = "The book also has the app's 3 picks from days 2 and 3."
  it('reached: says what is in the book, and goes on without asking again', async () => {
    const s = setup({ items: many, feats: manyFeats, book: { picks } })
    await begin(10)
    for (let i = 0; i < 10; i++) { await press('Keep'); await look() }
    expect(within(dialog()).getByRole('heading').textContent).toBe('You have your 10 photos')
    expect(dialog().textContent).toContain(others)
    expect(dialog().textContent).toContain('Stop any time. It carries on where you left off.')
    expect(document.activeElement?.textContent).toBe('You have your 10 photos') // not on a button that a key held down would press
    await press('Leave those out')
    expect(s.api().book.picks).toHaveLength(10)
    expect(dialog().textContent).not.toContain('The book also has')
    await press('Undo last')
    expect(dialog().textContent).toContain(others)
    await press('Keep going'); await look()
    expect(shown()).toEqual(['m10.jpg'])
    await press('Keep'); await look()
    expect(shown()).toEqual(['m11.jpg'])
    expect(s.api().book.choosing).toEqual({ goal: 10, passed: 10 })
    await press(/^Close/); fireEvent.click(open()); await look()
    expect(shown()).toEqual(['m11.jpg'])
  })
  it('left at the end, it is there again the next time; Build book builds', async () => {
    const { onBuild } = setup({ items: many, feats: manyFeats })
    await begin(10)
    for (let i = 0; i < 10; i++) { await press('Keep'); await look() }
    await press('Look at my 10')
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(open()); await settle()
    await press('Build book')
    expect(onBuild).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('everything seen before it: the skipped ones again, and the photos without a date', async () => {
    const s = setup({ items: [...small.slice(0, 5), item('n1.jpg', 5, 0, { takenAt: null }), item('n2.jpg', 5, 0, { takenAt: null })] })
    await begin(10); await press('Keep'); await look(); await press('Keep 1'); await look(); await press('Skip')
    expect(within(dialog()).getByRole('heading').textContent).toBe('You have gone through all your photos')
    expect(dialog().textContent).toContain('You kept 2 of the 10 you wanted.')
    expect(dialog().textContent).toContain('2 photos have no date, so they are not in the book.')
    await press('Look again at the ones you skipped'); await look()
    expect(shown()).toEqual(['y1.jpg', 'y3.jpg'])
    await press('Skip all'); await look()
    expect(shown()).toEqual(['b.jpg'])
    await press('Undo last'); await look() // which had changed nothing
    expect(shown()).toEqual(['y1.jpg', 'y3.jpg'])
    expect(decided(s.api().book)).toEqual({ 'a.jpg': true, 'y1.jpg': false, 'y2.jpg': true, 'y3.jpg': false, 'b.jpg': false })
    key('1'); await press('Keep 1'); await look(); await press('Keep')
    expect(within(dialog()).getByRole('heading').textContent).toBe('You have gone through all your photos')
    expect(s.api().book.picks.sort()).toEqual(['a.jpg', 'b.jpg', 'y1.jpg', 'y2.jpg'])
    await press('Put them on a day')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement?.getAttribute('data-date-tile')).toBe('n1.jpg')
  })
})

describe('by finger', () => {
  const stage = () => dialog().querySelector('.tb-choose__stage')!
  const finger = (type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', x: number, y = 300, extra = {}) =>
    fireEvent[type](stage(), { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, ...extra })
  const drag = (from: number, to: number, y1 = 300) => { finger('pointerDown', from); finger('pointerMove', (from + to) / 2, (300 + y1) / 2); finger('pointerMove', to, y1); finger('pointerUp', to, y1) }
  it('right keeps and left skips; a short, upward or edge one does nothing', async () => {
    const s = setup({ items: many, feats: manyFeats })
    await begin(10)
    drag(200, 215); drag(200, 270, 500); drag(5, 300); drag(window.innerWidth - 4, 300)
    finger('pointerDown', 200); finger('pointerMove', 320); finger('pointerCancel', 320)
    expect(decided(s.api().book)).toEqual({})
    finger('pointerDown', 200); finger('pointerMove', 320)
    expect(stage().getAttribute('data-way')).toBe('keep')
    finger('pointerUp', 320)
    await look()
    expect(stage().getAttribute('data-way')).toBeNull()
    drag(300, 100)
    expect(decided(s.api().book)).toEqual({ 'm00.jpg': true, 'm01.jpg': false })
  })
  it('a finger that was down on one photo never decides the next', async () => {
    const s = setup({ items: many, feats: manyFeats })
    await begin(10)
    finger('pointerDown', 200); finger('pointerMove', 250)
    key('ArrowLeft'); await look()
    finger('pointerMove', 330); finger('pointerUp', 330)
    expect(decided(s.api().book)).toEqual({ 'm00.jpg': false })
  })
  it('a second finger ends the drag, and neither finger then moves the photo', async () => {
    const s = setup({ items: many, feats: manyFeats })
    await begin(10)
    const two = { pointerId: 2, isPrimary: false }
    finger('pointerDown', 200); finger('pointerMove', 250)
    finger('pointerDown', 100, 300, two)
    expect(stage().getAttribute('data-way')).toBeNull()
    finger('pointerMove', 330); finger('pointerMove', 260, 300, two)
    finger('pointerUp', 330)
    finger('pointerMove', 300, 300, two); finger('pointerUp', 300, 300, two)
    expect(decided(s.api().book)).toEqual({})
    // The second one may come down beside the photo.
    finger('pointerDown', 200); finger('pointerMove', 250)
    fireEvent.pointerDown(button('Undo last'), { pointerId: 2, pointerType: 'touch', isPrimary: false, clientX: 300, clientY: 10 })
    finger('pointerMove', 330); finger('pointerUp', 330)
    expect(decided(s.api().book)).toEqual({})
  })
  it('while the page is zoomed in a finger looks around, and decides nothing', async () => {
    const zoom = Object.assign(new EventTarget(), { scale: 1 })
    vi.stubGlobal('visualViewport', zoom)
    const s = setup({ items: many, feats: manyFeats })
    await begin(10)
    const touchMove = () => fireEvent.touchMove(stage(), { touches: [{ clientX: 1, clientY: 1 }] })
    expect(touchMove()).toBe(false)
    act(() => { zoom.scale = 2; zoom.dispatchEvent(new Event('resize')) })
    expect(stage().hasAttribute('data-swipe')).toBe(false) // the browser's own panning
    expect(touchMove()).toBe(true)
    drag(200, 330); drag(300, 100)
    expect(decided(s.api().book)).toEqual({})
    act(() => { zoom.scale = 1; zoom.dispatchEvent(new Event('resize')) })
    drag(200, 330)
    expect(decided(s.api().book)).toEqual({ 'm00.jpg': true })
  })
})

describe('Enter', () => {
  const focused = () => document.activeElement?.textContent
  /** Enter as a browser does it: a key, then a click on the button that has the focus. */
  const enter = async () => { now += SEEN_MS + 1; const on = document.activeElement; if (key('Enter') && on instanceof HTMLButtonElement) fireEvent.click(on); await settle() }
  const mouse = async (name: string | RegExp) => { fireEvent.pointerDown(button(name)); button(name).focus(); await press(name) }
  const tab = (name: string | RegExp) => { key('Tab'); button(name).focus() }
  it('in a group goes on with what is chosen, wherever a click before it left the focus', async () => {
    const s = setup()
    await begin(10); await mouse('Skip')
    // By the time the new step is read out, the focus has moved: else moving it would cut that off.
    expect(focused()).toBe('Keep 1')
    await look(); key('1'); key('2'); key('3')
    await enter()
    expect(decided(s.api().book)).toEqual({ 'a.jpg': false, 'y1.jpg': true, 'y2.jpg': false, 'y3.jpg': true })
  })
  it('after Undo last it doesn\'t undo again', async () => {
    const s = setup()
    await begin(10); await press('Skip'); await look(); await press('Skip all'); await look()
    await mouse('Undo last'); await look()
    expect(focused()).toBe('Keep none') // as it was left
    await enter()
    expect(decided(s.api().book)).toEqual({ 'a.jpg': false })
    key('1'); await enter()
    expect(decided(s.api().book)).toEqual({ 'a.jpg': false, 'y1.jpg': true, 'y2.jpg': false, 'y3.jpg': false })
  })
  it('presses another button when Tab went there, and a number goes back to Keep', async () => {
    const s = setup()
    await begin(10); await press('Skip'); await look()
    tab('Skip all'); key('3')
    expect(focused()).toBe('Keep 2')
    tab(/^y3\.jpg/); await enter()
    expect(button('Keep 1')).toBeTruthy()
    tab('Skip all'); await enter()
    expect(decided(s.api().book)).toEqual({ 'a.jpg': false, 'y1.jpg': false, 'y2.jpg': false, 'y3.jpg': false })
  })
  it('with a click on Skip all that came too soon, or none chosen, it skips nothing', async () => {
    const s = setup()
    await begin(10); await press('Skip'); await settle()
    fireEvent.pointerDown(button('Skip all')); button('Skip all').focus(); fireEvent.click(button('Skip all'))
    await look(); key('2')
    expect(button('Keep none')).toBeTruthy()
    button('Skip all').focus()
    await enter()
    expect(decided(s.api().book)).toEqual({ 'a.jpg': false })
  })
  it('the focus is on Keep before the new step is said', async () => {
    setup()
    await begin(10); button('Skip').focus()
    const status = within(dialog()).getByRole('status'), at: (string | undefined)[] = []
    const seen = new MutationObserver(() => at.push(focused()))
    seen.observe(status, { childList: true, characterData: true, subtree: true })
    const order: string[] = []
    button('Keep').addEventListener('focus', () => order.push(status.textContent!))
    await press('Skip')
    seen.disconnect()
    expect(at.at(-1)).toBe('Keep 1')
    expect(order).toHaveLength(1)
    expect(order[0]).not.toContain('Skipped.')
    expect(status.textContent).toMatch(/^Skipped\./)
  })
})

describe('a second press where the buttons have changed', () => {
  const again = (name: string | RegExp) => { now += 50; fireEvent.click(button(name)) }
  it('on closing and opening the large view does nothing', async () => {
    const s = setup()
    await begin(10); await press('Keep'); await look()
    await press('Show y3.jpg large'); again('Choose this one')
    expect(button('Choose this one').getAttribute('aria-pressed')).toBe('false')
    await press('Back to all 3'); again('Skip all'); again('Keep 1')
    expect(Object.keys(decided(s.api().book))).toEqual(['a.jpg'])
    await press('Skip all')
    expect(Object.keys(decided(s.api().book))).toHaveLength(4)
  })
  it('on closing the form for the number neither', async () => {
    const s = setup()
    await begin(10); await press(/^0 of 10 kept/); await press('Use this number'); again('Skip'); again('Keep')
    expect(decided(s.api().book)).toEqual({})
    await press('Keep')
    expect(decided(s.api().book)).toEqual({ 'a.jpg': true })
  })
  it('nor marks or enlarges one of the alike photos that come under it', async () => {
    const s = setup({ items: small.slice(1, 4) })
    fireEvent.click(open()); await settle(); await press('Start'); again(/^y1\.jpg/); again('Show y3.jpg large')
    expect(button('Keep 1')).toBeTruthy()
    await look(); await press('Skip all'); await press('Look again at the ones you skipped'); again(/^y1\.jpg/)
    expect(button('Keep none')).toBeTruthy()
    // The number keys are not a second press, and a moment later nor is a click.
    key('1'); expect(button('Keep 1')).toBeTruthy()
    await press(/^y3\.jpg/); expect(button('Keep 2')).toBeTruthy()
    expect(s.api().book.picks).toEqual([])
  })
  it('nor on the last ones, the end, and on going on from there', async () => {
    const s = setup({ items: small.slice(5) })
    await begin(10); await press('Keep'); await look(); await press('Skip')
    again('Leave them out')
    expect(decided(s.api().book)).toEqual({ 'c.jpg': true, 'd.jpg': false })
    await press('Leave them out')
    again('Look again at the ones you skipped')
    expect(within(dialog()).getByRole('heading').textContent).toBe('You have gone through all your photos')
    again('Build book'); again('Look at my 1')
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
  it('nor answers what "Rebuild layout" asks: that comes a moment later', async () => {
    const { onBuild } = setup({ items: small.slice(5, 7), hasPages: true })
    await begin(10); await press('Keep'); await look(); await press('Keep')
    await press('Rebuild layout')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onBuild).not.toHaveBeenCalled()
    await act(async () => { await new Promise((r) => setTimeout(r, SEEN_MS + 30)) })
    expect(onBuild).toHaveBeenCalledTimes(1)
  })
  it('nor in the grid behind it', async () => {
    const s = setup()
    await begin(10); await press(/^Close/)
    now += 100
    fireEvent.click(screen.getByRole('button', { name: 'b.jpg, not picked' }))
    expect(s.api().book.picks).toEqual([])
    now += SEEN_MS
    fireEvent.click(screen.getByRole('button', { name: 'b.jpg, not picked' }))
    expect(s.api().book.picks).toEqual(['b.jpg'])
  })
})

describe('changing the number', () => {
  const field = () => within(dialog()).getByRole<HTMLInputElement>('spinbutton')
  it('starts in the field, and the keys that take back do nothing there', async () => {
    const s = setup()
    await begin(10); await press('Keep'); await look()
    await press(/^1 of 10 kept/)
    expect(document.activeElement).toBe(field())
    key('Backspace'); key('z', { ctrlKey: true })
    within(dialog()).getByRole('heading').focus()
    key('Backspace'); key('z', { ctrlKey: true }); key('z', { metaKey: true })
    expect(field()).toBeTruthy()
    expect(decided(s.api().book)).toEqual({ 'a.jpg': true })
    await press('Cancel')
    expect(document.activeElement?.textContent).toBe('Keep 1')
  })
  it('at first it is in the field too, but not on a touch screen, where that brings up the keyboard', async () => {
    setup()
    fireEvent.click(open()); await settle()
    expect(document.activeElement).toBe(field())
    cleanup()
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /coarse/.test(q), media: q, addEventListener() {}, removeEventListener() {} }))
    setup()
    fireEvent.click(open()); await settle()
    expect(document.activeElement).not.toBe(field())
    expect(dialog().contains(document.activeElement)).toBe(true)
  })
  it('is offered with the last ones and at the end too', async () => {
    const s = setup({ items: small.slice(5) })
    await begin(10); await press('Keep'); await look(); await press('Keep')
    await press('Change the number')
    fireEvent.change(field(), { target: { value: '12' } }); await press('Use this number')
    expect(within(dialog()).getByRole('heading').textContent).toBe('The last ones')
    await press('Leave them out'); await press('Change the number')
    fireEvent.change(field(), { target: { value: '15' } }); await press('Use this number')
    expect(dialog().textContent).toContain('You kept 2 of the 15 you wanted.')
    expect(s.api().book.choosing).toEqual({ goal: 15 })
  })
})

describe('looking again', () => {
  it('goes on where it was after the goal is reached midway', async () => {
    const s = setup({ items: many.slice(0, 14), feats: manyFeats })
    await begin(10)
    for (let i = 0; i < 14; i++) { await press(i < 6 ? 'Skip' : 'Keep'); await look() }
    expect(dialog().textContent).toContain('You kept 8 of the 10 you wanted.')
    await press('Look again at the ones you skipped'); await look()
    await press('Skip'); await look(); await press('Keep'); await look(); await press('Keep')
    expect(within(dialog()).getByRole('heading').textContent).toBe('You have your 10 photos')
    await press('Keep going'); await look()
    expect(shown()).toEqual(['m03.jpg'])
    for (let i = 0; i < 3; i++) { await press('Skip'); await look() }
    expect(within(dialog()).queryByRole('button', { name: 'Keep going' })).toBeNull()
    expect(s.api().book.picks).toHaveLength(10)
    await press('Look again at the ones you skipped'); await look()
    expect(shown()).toEqual(['m00.jpg'])
  })
  it('meets a skipped one that has no day any more', async () => {
    const wa = item('IMG-20250101-WA0001.jpg', 5, 0, { takenAt: null })
    const photos = [small[0], wa].map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt, ...(i === wa ? { decided: true as const } : {}) }))
    const s = setup({ items: datedItems([small[0], wa], { photos, picks: [], cameraOffsetsMin: {} }), feats: new Map([['a.jpg', feat(0)], [wa.id, feat(1)]]), book: { photos } })
    await begin(10); await press('Keep')
    expect(dialog().textContent).not.toContain('no date')
    await press('Look again at the ones you skipped'); await look()
    expect(shown()).toEqual([wa.id])
    expect(within(dialog()).getByRole('heading').textContent).toBe('No date')
    expect(within(dialog()).getByRole('status').textContent).toMatch(/Photo IMG-20250101-WA0001\.jpg, no date\.$/)
    await press('Keep')
    expect(s.api().book.picks).toContain(wa.id)
    expect(dialog().textContent).toContain('1 photo has no date, so it is not in the book.')
  })
})

describe('a skipped photo without a day', () => {
  it('counts towards the goal when it is kept after all', async () => {
    const eleven = many.slice(0, 11), gone = eleven[10].id
    const photos = eleven.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.id === gone ? null : i.takenAt, decided: true as const }))
    setup({ items: eleven.map((i) => (i.id === gone ? { ...i, takenAt: null } : i)), feats: manyFeats, book: { photos, picks: eleven.slice(0, 9).map((i) => i.id), choosing: { goal: 10 } } })
    fireEvent.click(open()); await settle()
    await press('Look again at the ones you skipped'); await look(); await press('Skip'); await look()
    expect(shown()).toEqual([gone])
    await press('Keep')
    expect(within(dialog()).getByRole('heading').textContent).toBe('You have your 10 photos')
    expect(button('Look at my 10')).toBeTruthy()
    expect(dialog().textContent).toContain('1 photo has no date, so it is not in the book.')
  })
})

describe('undo', () => {
  const title = (t: string) => (b: Book) => ({ ...b, title: t })
  it('takes back one step for a double click or tap, and one for each press after another', async () => {
    const s = setup({ items: many, feats: manyFeats }), n = () => s.api().book.picks.length
    /** A press of the mouse or a finger, so long after the one before; `detail` counts as the browser does. */
    const click = async (after: number, detail: number) => { now += after; fireEvent.click(button('Undo last'), { detail }); await settle() }
    await begin(20)
    for (let i = 0; i < 9; i++) { await press('Keep'); await look() }
    await click(1000, 1); await click(120, 2)
    expect(n()).toBe(8)
    await click(1000, 1); await click(SEEN_MS + 20, 2); await click(SEEN_MS + 20, 3)
    expect(n()).toBe(5)
    // The keyboard and assistive tools press once each, however quickly, on the button too.
    now += 1000
    key('Backspace'); now += 60; key('z', { ctrlKey: true }); now += 60
    await click(0, 0); await click(60, 0)
    expect(n()).toBe(1)
    // Straight after a choice it counts: that press was for another button.
    await look(); await press('Keep'); await click(80, 1)
    expect(n()).toBe(1)
  })
  it('of a visit ends where the history can\'t take its steps back one by one', async () => {
    const some = Array.from({ length: 220 }, (_, i) => item(`k${String(i).padStart(3, '0')}.jpg`, 5 + Math.floor(i / 50), i % 50))
    const s = setup({ items: some, feats: new Map(some.map((it, i) => [it.id, feat(i)])) })
    // Choices between edits of the pages, from before the visit.
    for (let i = 0; i < 100; i++) act(() => { s.api().apply(title(`t${i}`)); s.api().apply(decidePhotos(new Map([[some[i].id, i % 2 === 0]])), { choice: true }) })
    await begin(500)
    for (let i = 0; i < 120; i++) { await press('Keep'); await look() }
    await press('Look again at the ones you skipped'); await look()
    for (let i = 0; i < 50; i++) { await press('Keep'); await look() }
    let n = 0
    while (button('Undo last').getAttribute('aria-disabled') === 'false') { await press('Undo last'); n++ }
    expect(n).toBeGreaterThan(50)
    expect(n).toBeLessThanOrEqual(100) // of 170
    await press('Undo last'); key('Backspace')
    expect(s.api().book.title).toBe('t99')
    expect(s.api().book.picks).toHaveLength(50 + 170 - n)
  }, 30_000)
  it('taps in the grid are choices: hundreds of them leave the edits of the pages in reach', () => {
    const s = setup()
    act(() => s.api().apply(title('mine')))
    for (let i = 0; i < 205; i++) fireEvent.click(screen.getByRole('button', { name: /^b\.jpg, (not )?picked$/ }))
    while (s.api().canUndo) act(() => s.api().undo())
    expect(s.api().book.title).toBe('T')
  })
})
