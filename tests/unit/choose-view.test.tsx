// @vitest-environment happy-dom
// Going through the photos one by one, on the Pick screen: by button, key and finger, there and back.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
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

function setup(o: { items?: MediaItem[]; feats?: Map<string, Features>; book?: Partial<Book>; missing?: string[]; busy?: boolean } = {}) {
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
        <PickScreen items={items} videos={[]} features={o.feats ?? smallFeats} perDay={8} onPerDay={() => {}} onBuild={onBuild} onTrim={() => {}} hasPages={false} busy={!!o.busy} />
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
const press = async (name: string | RegExp) => { fireEvent.click(button(name)); await settle() }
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
    expect(within(dialog()).getByRole('heading').textContent).toBe('You have seen all your photos')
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
    expect(within(dialog()).getByRole('heading').textContent).toBe('You have seen all your photos')
    expect(dialog().textContent).toContain('You kept 2 of the 10 you wanted.')
    expect(dialog().textContent).toContain('2 photos have no date, so they were not shown.')
    await press('Look again at the ones you skipped'); await look()
    expect(shown()).toEqual(['y1.jpg', 'y3.jpg'])
    await press('Skip all'); await look()
    expect(shown()).toEqual(['b.jpg'])
    await press('Undo last'); await look() // which had changed nothing
    expect(shown()).toEqual(['y1.jpg', 'y3.jpg'])
    expect(decided(s.api().book)).toEqual({ 'a.jpg': true, 'y1.jpg': false, 'y2.jpg': true, 'y3.jpg': false, 'b.jpg': false })
    key('1'); await press('Keep 1'); await look(); await press('Keep')
    expect(within(dialog()).getByRole('heading').textContent).toBe('You have seen all your photos')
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
})
