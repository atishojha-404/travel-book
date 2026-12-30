// The whole book as small pages, in the spreads they are printed in, over the whole screen: to see it at a glance, go to
// a page, and move, copy, add or delete pages. The order itself is core/pageOrder's, the arithmetic pagesLayout's.
// Pages stand where numbers put them, so only those in sight exist, and what is on them is drawn a little at a time.
import { Component, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, ArrowLeftRight, ArrowRight, Check, Copy, FilePlus2, Redo2, Trash2, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react'
import type { Book, Page } from '../core/model'
import { insertPageAfter, isEmptyContent, type Op } from '../core/ops'
import { SERVES, bodyOf, canCopy, dayOrder, deletable, deletePages, dropIndex, duplicatePages, earlierPlace, laterPlace, movePages, placeForNumber, whyStays, withPartners } from '../core/pageOrder'
import { ConfirmDialog } from './ConfirmDialog'
import { TAP_SLOP } from './Editor/gestures'
import { DrawQueue } from './drawQueue'
import { dialogOpen, isTyping } from './keys'
import { Button, IconButton, Modal, cx } from './kit'
import { gapAt, gapBefore, gridFor, mostCols, pagesInRows, placeOf, rowOf, rowTop, stepIn, usualCols, type Gap } from './pagesLayout'
import { guardPress } from './pressGuard'
import { PageView } from './render/PageView'
import { isFinger, mainlyTouch, useTouch } from './touch'
import { useBook } from './useBook'

/** A finger held still this long (ms) takes the page up. */
export const HOLD_MS = 400
/** The mouse has to go this far (px) before a press is a drag. */
const MOUSE_SLOP = 5
/** Within this of the top or bottom (px) a drag scrolls, at most so far per frame. */
const NEAR_END = 64, SCROLL_STEP = 16
const UNDER = { finger: 44, mouse: 30 }

const pagesText = (n: number) => (n === 1 ? '1 page' : `${n} pages`)
const KIND_NAME: Partial<Record<Page['kind'], string>> = { cover: 'Cover', crew: 'Crew', dedication: 'Dedication', back: 'Back cover' }
/** '4', '4 and 5', '4 to 9', or how many when they are here and there. */
function numbersText(at: number[]): string {
  if (at.length === 1) return `page ${at[0] + 1}`
  if (at.length === 2) return `pages ${at[0] + 1} and ${at[1] + 1}`
  return at[at.length - 1] - at[0] === at.length - 1 ? `pages ${at[0] + 1} to ${at[at.length - 1] + 1}` : `${at.length} pages`
}
/** What is on a page, for a screen reader. */
function contentsText(p: Page): string {
  if (KIND_NAME[p.kind]) return KIND_NAME[p.kind]!
  const day = p.day === undefined ? '' : `Day ${p.day}, `
  if (p.elements.some((e) => e.type === 'photo' && e.panorama)) return `${day}photo across both pages`
  const photos = p.elements.filter((e) => e.type === 'photo').length
  return day + (photos ? `${photos} photo${photos === 1 ? '' : 's'}` : p.elements.length ? (p.elements.some((e) => e.type === 'text') ? 'words' : 'no photos') : p.kind === 'notes' ? 'blank notes page' : 'blank')
}

// ---- Drawing the pages, nearest first, without holding up a scroll -----------------------------------

/** What a page's drawing reads of the book besides the page. */
const DRAWN_FROM = ['theme', 'cover', 'backCover', 'trim', 'bleed', 'safe', 'gutterSafe', 'photos', 'userStickers', 'lang', 'pageNumbers'] as const satisfies readonly (keyof Book)[]

/** A page as the editor draws it, small. A page that only got another place is drawn again just when the book shows page numbers. */
const Small = memo(function Small({ page, book, scale }: { page: Page; book: Book; index: number; scale: number }) {
  return <PageView page={page} book={book} scale={scale} data-testid="small-page" data-index={undefined} data-side={undefined} />
}, (a, b) => a.page === b.page && a.scale === b.scale && (a.index === b.index || !b.book.pageNumbers) && DRAWN_FROM.every((k) => a.book[k] === b.book[k]))

/** Holds a page whose drawing threw: its paper stays, the other pages go on, and the queue tries it again. */
class Tried extends Component<{ children: ReactNode; onFail(): void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onFail() }
  render() { return this.state.failed ? null : this.props.children }
}
/** Tells when what stands before it is on the screen. */
function Drew({ onDrawn }: { onDrawn(): void }) { useEffect(onDrawn, [onDrawn]); return null }

interface TileActions {
  press(e: MouseEvent, index: number): void
  tick(e: MouseEvent, index: number): void
  down(e: PointerEvent, index: number): void
  focused(index: number): void
  menu(e: MouseEvent): void
}
interface TileProps {
  page: Page; book: Book; index: number; count: number
  x: number; y: number; w: number; h: number; under: number
  on: boolean; lifted: boolean; current: boolean; stop: boolean
  /** Why it has no tick. */
  stays: string | null
  /** The other half of its panorama. */
  mate: number | null
  dayTag: number | null
  queue: DrawQueue; act: TileActions
}

const Tile = memo(function Tile({ page, book, index, count, x, y, w, h, under, on, lifted, current, stop, stays, mate, dayTag, queue, act }: TileProps) {
  const [drawn, setDrawn] = useState(false)
  const at = useRef(index)
  useLayoutEffect(() => { at.current = index })
  const [job] = useState(() => ({}))
  useEffect(() => {
    queue.add(job, { index: () => at.current, draw: () => setDrawn(true) })
    return () => queue.done(job)
  }, [queue, job])
  const onDrawn = useCallback(() => queue.done(job), [queue, job])
  const name = KIND_NAME[page.kind]
  return (
    <li className={cx('tb-pages__tile', on && 'is-on', lifted && 'is-lifted', current && 'is-current')} aria-setsize={count} aria-posinset={index + 1} data-page={page.id} data-index={index}
      style={{ width: w, transform: `translate(${x}px, ${y}px)` }}>
      <button type="button" className="tb-pages__go" style={{ height: h }} tabIndex={stop ? 0 : -1} aria-current={current ? 'page' : undefined} aria-describedby="tb-pages-keys"
        aria-label={`Page ${index + 1}, ${contentsText(page)}${on ? ', selected' : ''}`} onFocus={() => act.focused(index)}
        onClick={(e) => act.press(e, index)} onPointerDown={(e) => act.down(e, index)} onContextMenu={act.menu}>
        <span className="tb-pages__sheet" aria-hidden="true">{drawn && <Tried onFail={() => setDrawn(false)}><Small page={page} book={book} index={index} scale={w / book.trim.w} /><Drew onDrawn={onDrawn} /></Tried>}</span>
        {dayTag !== null && <span className="tb-pages__day" aria-hidden="true">Day {dayTag}</span>}
      </button>
      {stays === null ? (
        <button type="button" role="checkbox" className="tb-pages__tick" style={{ height: under }} tabIndex={-1} aria-checked={on}
          aria-label={mate === null ? `Select page ${index + 1}` : `Select pages ${Math.min(index, mate) + 1} and ${Math.max(index, mate) + 1}`} onClick={(e) => act.tick(e, index)}>
          <span className="tb-pages__box" aria-hidden="true">{on && <Check strokeWidth={3.5} />}</span>{index + 1}
        </button>
      ) : <span className="tb-pages__name" style={{ height: under }} aria-hidden="true">{name && w >= 64 ? name : index + 1}</span>}
    </li>
  )
})

// ---- The view ----------------------------------------------------------------------------------------

/** A press that may become a drag, or is one. */
interface Press { id: number; index: number; finger: boolean; x: number; y: number; timer?: ReturnType<typeof setTimeout>; dragging: boolean
  /** It has gone from where it began; until then nothing is moved. */
  left: boolean }
interface Drag { ids: ReadonlySet<string>; first: number
  /** Where it may land; null where it would stay. */
  gap: Gap | null; out: boolean }

export interface PagesViewProps {
  /** The page one comes from. */
  current: string | null
  /** To a page in the editor (closes the view). */
  onGo(pageId: string): void
  /** Closed without choosing a page. */
  onClose(): void
  returnFocusTo?: RefObject<HTMLElement | null>
}

export function PagesView({ current, onGo, onClose, returnFocusTo }: PagesViewProps) {
  const { book, apply, undo, redo, canUndo, canRedo } = useBook()
  const { pages } = book, count = pages.length
  const touch = useTouch(), under = mainlyTouch() ? UNDER.finger : UNDER.mouse

  // The room, the grid and what is in sight of it.
  const scroller = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: 800, height: 600 })
  const [wanted, setWanted] = useState<number | null>(null)
  // Not anew for each page added: the pages would change size under the hand.
  const usual = useMemo(() => usualCols(count, book.trim, room, under), [room, under]) // eslint-disable-line react-hooks/exhaustive-deps
  const cols = Math.min(mostCols(room.width), wanted ?? usual)
  const grid = useMemo(() => gridFor(count, book.trim, room, cols, under), [count, book.trim, room, cols, under])
  const [seen, setSeen] = useState({ first: 0, last: 6 })
  const queue = useRef<DrawQueue>(null)
  queue.current ??= new DrawQueue()
  const look = useCallback(() => {
    const box = scroller.current
    if (!box) return
    const height = box.clientHeight || 600
    const first = Math.floor(box.scrollTop / grid.rowH) - 1, last = Math.floor((box.scrollTop + height) / grid.rowH) + 1
    queue.current!.middle = 2 * grid.cols * ((first + last + 1) / 2)
    setSeen((s) => (s.first === first && s.last === last ? s : { first, last }))
  }, [grid])
  useLayoutEffect(() => {
    const box = scroller.current!
    const measure = () => setRoom((r) => { const n = { width: box.clientWidth || 800, height: box.clientHeight || 600 }; return n.width === r.width && n.height === r.height ? r : n })
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    return () => ro.disconnect()
  }, [])

  // The page the keys are on; the one the view opens at, and after an edit the first of the pages it was about.
  const indexOf = useMemo(() => new Map(pages.map((p, i) => [p.id, i])), [pages])
  const [activeId, setActiveId] = useState<string | null>(current)
  const lastActive = useRef(0)
  const active = indexOf.get(activeId ?? '') ?? Math.min(lastActive.current, count - 1)
  useLayoutEffect(() => { lastActive.current = active })

  /** Scrolls as little as shows the page, or puts it in the middle. */
  const show = useCallback((index: number, middle = false) => {
    const box = scroller.current
    if (!box) return
    const top = rowTop(grid, rowOf(grid, index)), height = box.clientHeight || 600
    if (middle) box.scrollTop = Math.max(0, top - (height - grid.rowH) / 2)
    else if (top < box.scrollTop) box.scrollTop = top - 8
    else if (top + grid.rowH > box.scrollTop + height) box.scrollTop = top + grid.rowH - height
  }, [grid])
  // With other small pages (another size or shape of screen) the same page stays in sight.
  const shape = `${grid.cols} ${grid.w}`
  useLayoutEffect(() => { show(active, true); look() }, [shape]) // eslint-disable-line react-hooks/exhaustive-deps
  const toShow = useRef<string | null>(null)
  useLayoutEffect(() => {
    const i = indexOf.get(toShow.current ?? '')
    toShow.current = null
    if (i !== undefined) show(i)
    look()
  }, [indexOf, show, look])

  const tileButton = (index: number) => scroller.current?.querySelector<HTMLElement>(`[data-index="${index}"] > .tb-pages__go`)
  const focusActive = useRef(false)
  useEffect(() => { tileButton(active)?.focus({ preventScroll: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!focusActive.current) return
    focusActive.current = false
    tileButton(active)?.focus({ preventScroll: true })
  })

  // The ticked pages, by id; one that an undo took away is no longer among them.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const chosen = useMemo(() => withPartners(book, [...ticked]), [book, ticked])
  const chosenSet = useMemo(() => new Set(chosen), [chosen])
  const chosenAt = chosen.map((id) => indexOf.get(id)!)
  const spots = chosenAt.length ? { first: chosenAt[0], last: chosenAt[chosenAt.length - 1] } : null
  const between = spots ? withPartners(book, pages.slice(spots.first, spots.last + 1).map((p) => p.id)) : []
  const lastTicked = useRef<string | null>(null)

  // What was done, or why it can't be; until the selection changes.
  const [said, setSaid] = useState<string | null>(null)
  const order = useMemo(() => dayOrder(pages), [pages])

  function choose(ids: readonly string[]) { setTicked(new Set(ids)); setSaid(null) }
  function toggle(index: number) {
    const id = pages[index].id, stays = whyStays(book, id)
    if (stays) { setSaid(`${stays}.`); return }
    const unit = withPartners(book, [id])
    lastTicked.current = id
    choose(chosenSet.has(id) ? chosen.filter((x) => !unit.includes(x)) : [...chosen, ...unit])
  }
  /** Ticks the run from the last ticked page to this one, besides what is ticked. */
  function tickTo(index: number, from = indexOf.get(lastTicked.current ?? '') ?? index) {
    const [a, z] = from < index ? [from, index] : [index, from]
    lastTicked.current = pages[from].id
    choose(withPartners(book, [...chosen, ...pages.slice(a, z + 1).map((p) => p.id)]))
  }

  /** One edit, worked out once (new pages get their ids then), with what to say of it and which pages are ticked after it. */
  function edit(op: Op, then: (next: Book) => { ids: readonly string[]; say: string }): boolean {
    const next = op(book)
    if (next === book) return false
    apply(() => next)
    const { ids, say } = then(next)
    const now = dayOrder(next.pages)
    const about = now && now !== order ? ` ${now}. Headings and dates stay on their pages.` : order && !now ? ' The pages follow the days again.' : ''
    const size = next.pages.length === count ? '' : ` The book now has ${next.pages.length} pages.`
    setTicked(new Set(ids))
    setSaid(say + size + about)
    lastTicked.current = ids[0] ?? null
    if (ids.length) { setActiveId(ids[0]); toShow.current = ids[0] }
    return true
  }
  const numberIn = (b: Book, id: string) => b.pages.findIndex((p) => p.id === id) + 1
  function move(ids: readonly string[], before: string | null) {
    const done = edit(movePages(ids, before), (next) => {
      // A blank notes page put at the end is one of those that pad the book, which come and go as it needs them.
      const { end } = bodyOf(next.pages), stand = ids.filter((id) => { const n = numberIn(next, id); return n > 0 && n <= end })
      const joined = ids.filter((id) => !stand.includes(id)).map((id) => numberIn(book, id) - 1)
      const moved = !stand.length ? '' : stand.length === 1 ? `Page ${numberIn(book, stand[0])} is now page ${numberIn(next, stand[0])}.` : `${pagesText(stand.length)} moved. They now start at page ${numberIn(next, stand[0])}.`
      const gone = !joined.length ? '' : `${numbersText(joined).replace(/^p/, 'P')} ${joined.length === 1 ? 'is' : 'are'} blank and joined the blank pages at the end.`
      return { ids: stand, say: [moved, gone].filter(Boolean).join(' ') }
    })
    if (!done) setSaid(ids.length === 1 ? 'The page stays where it is.' : 'The pages stay where they are.')
  }
  /** The ticked pages, or for the keys the one they are on. */
  const NONE = 'Select a page first: press the box under it.'
  const target = (index?: number): string[] | null => {
    if (chosen.length) return chosen
    if (index === undefined) { setSaid(NONE); return null }
    const stays = whyStays(book, pages[index].id)
    if (stays) { setSaid(`${stays}.`); return null }
    return withPartners(book, [pages[index].id])
  }
  function moveBy(dir: 1 | -1, index?: number) {
    const ids = target(index)
    if (!ids) return
    const place = (dir < 0 ? earlierPlace : laterPlace)(book, ids)
    if (place === undefined) setSaid(dir < 0 ? 'It can go no earlier: the cover, crew and dedication come first.' : 'It can go no later: only blank pages and the back cover come after it.')
    else move(ids, place)
  }
  function duplicate() {
    const ids = target()?.filter((id) => canCopy(book, id))
    if (!ids) return
    if (!ids.length) { setSaid('Blank pages at the end are added as the book needs them.'); return }
    edit(duplicatePages(ids), (next) => {
      // New blank pages of the padding come after them.
      const made = next.pages.filter((p) => !indexOf.has(p.id) && !p.filler).map((p) => p.id).slice(0, ids.length)
      const n = numberIn(next, made[0])
      return { ids: made, say: ids.length === 1 ? `Page copied. The copy is page ${n}.` : `${pagesText(ids.length)} copied. The copies start at page ${n}.` }
    })
  }
  function add() {
    if (!target()) return
    edit(insertPageAfter(spots!.last), (next) => {
      const made = next.pages.find((p) => !indexOf.has(p.id) && p.kind === 'content' && !p.filler)!
      return { ids: [made.id], say: `Blank page added. It is page ${numberIn(next, made.id)}.` }
    })
  }
  const [asking, setAsking] = useState<'delete' | 'place' | null>(null)
  const askedFrom = useRef<HTMLElement | null>(null)
  const ask = (what: 'delete' | 'place') => { askedFrom.current = document.activeElement as HTMLElement | null; setAsking(what) }
  const goes = deletable(book, chosen), goesAt = goes.map((id) => indexOf.get(id)!)
  function askDelete(index?: number) {
    const ids = target(index)
    if (!ids) return
    if (!deletable(book, ids).length) { setSaid('Blank pages at the end keep the book a multiple of 4 pages.'); return }
    choose(ids); ask('delete')
  }
  function remove() {
    setAsking(null)
    const near = pages.slice(spots?.last ?? 0).find((p) => !chosenSet.has(p.id))?.id ?? null
    edit(deletePages(goes), (next) => {
      // The app puts its own blank page before a panorama that needs one; it may look as if nothing went.
      const instead = goesAt.some((i) => isEmptyContent(pages[i]) && pages[i + 1] && !goes.includes(pages[i + 1].id) && whyStays(next, next.pages[numberIn(next, pages[i + 1].id) - 2]?.id ?? '') === SERVES)
      return { ids: [], say: `${goes.length === 1 ? 'Page' : pagesText(goes.length)} deleted.${instead ? ' A blank page of the app is there now: it keeps the photo across both pages on one spread.' : ''}` }
    })
    setActiveId(near); toShow.current = near; focusActive.current = true
  }
  const back = (f: () => void, ok: boolean, words: string) => () => { if (ok) { f(); setSaid(words) } }
  /** What had the focus last in the view. */
  const hadFocus = useRef<HTMLElement | null>(null)
  // A button that can no longer be pressed, or a page that an undo took away, doesn't take the focus with it.
  useLayoutEffect(() => {
    const had = hadFocus.current, now = document.activeElement
    if (asking || !had || (now && now !== document.body && now !== had)) return
    if (had.isConnected && !had.matches(':disabled')) return
    const other = had.isConnected ? Array.from(had.parentElement!.querySelectorAll<HTMLElement>(`button[data-beside="${had.dataset.beside}"]:not(:disabled)`))[0] : undefined
    ;(other ?? tileButton(active))?.focus({ preventScroll: true })
  })
  const takeBack = back(undo, canUndo, 'Taken back.'), again = back(redo, canRedo, 'Done again.')

  // ---- Dragging ----
  const press = useRef<Press | null>(null)
  const pointer = useRef({ x: 0, y: 0 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const wasDrag = useRef(false)
  const setDragging = (d: Drag | null) => { dragRef.current = d; setDrag(d) }

  function placeGhost() {
    if (ghost.current) ghost.current.style.transform = `translate(${pointer.current.x}px, ${pointer.current.y}px)`
  }
  /** Where the drag is now: the nearest place it may land. */
  function follow() {
    const d = dragRef.current, box = scroller.current
    if (!d || !box) return
    placeGhost()
    const r = box.getBoundingClientRect(), { x, y } = pointer.current
    const out = x < r.left - 40 || x > r.right + 40 || y < r.top - 80 || y > r.bottom + 80
    const near = out ? null : gapAt(grid, count, x - r.left, y - r.top + box.scrollTop)
    const at = near && dropIndex(book, near.index)
    // Beside the page it was taken up by is where it began.
    const own = withPartners(book, [pages[d.first].id]).map((id) => indexOf.get(id)!)
    const stays = !press.current?.left || at === dropIndex(book, own[0]) || at === dropIndex(book, own[own.length - 1] + 1)
    const gap = near && at !== null && !stays ? (at === near.index ? near : gapBefore(grid, at)) : null
    if (out !== d.out || gap?.index !== d.gap?.index || gap?.x !== d.gap?.x || gap?.y !== d.gap?.y) setDragging({ ...d, gap, out })
  }
  function begin(p: Press) {
    const id = pages[p.index]?.id
    if (id === undefined) return
    const stays = whyStays(book, id)
    if (stays) { press.current = null; wasDrag.current = true; setSaid(`${stays}.`); return }
    p.dragging = true
    wasDrag.current = true
    const ids = chosenSet.has(id) ? chosen : withPartners(book, [id])
    setSaid(null)
    setActiveId(id)
    setDragging({ ids: new Set(ids), first: p.index, gap: null, out: false })
  }
  function letGo(drop: boolean) {
    const p = press.current, d = dragRef.current
    if (p?.timer) clearTimeout(p.timer)
    press.current = null
    if (!d) return
    setDragging(null)
    if (drop && d.gap) { focusActive.current = true; move(pages.filter((x) => d.ids.has(x.id)).map((x) => x.id), pages[d.gap.index]?.id ?? null) }
    else setSaid('Nothing was moved.')
  }
  const latest = useRef({ follow, begin, letGo })
  useLayoutEffect(() => { latest.current = { follow, begin, letGo } })
  useEffect(() => {
    const move = (e: globalThis.PointerEvent) => {
      const p = press.current
      if (!p || e.pointerId !== p.id) return
      pointer.current = { x: e.clientX, y: e.clientY }
      const far = Math.hypot(e.clientX - p.x, e.clientY - p.y)
      if (far > (p.finger ? TAP_SLOP : MOUSE_SLOP)) p.left = true
      if (!p.dragging) {
        // A finger that moves first scrolls.
        if (p.finger) { if (far > TAP_SLOP) latest.current.letGo(false) } else if (far > MOUSE_SLOP) latest.current.begin(p)
      }
      latest.current.follow()
    }
    const up = (e: globalThis.PointerEvent) => { if (press.current?.id === e.pointerId) latest.current.letGo(e.type === 'pointerup') }
    const second = (e: globalThis.PointerEvent) => { if (press.current && !e.isPrimary) latest.current.letGo(false) }
    const lost = () => latest.current.letGo(false)
    // A drag's own click is no press, however long after the drag ended it comes: until the next press begins.
    const anew = () => { wasDrag.current = false }
    const box = scroller.current!
    // Once a page is taken up, the finger no longer scrolls.
    const hold = (e: TouchEvent) => { if (press.current?.dragging && e.cancelable) e.preventDefault() }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
    window.addEventListener('pointerdown', second, true); window.addEventListener('pointerdown', anew, true); window.addEventListener('blur', lost)
    box.addEventListener('touchmove', hold, { passive: false })
    return () => {
      if (press.current?.timer) clearTimeout(press.current.timer)
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
      window.removeEventListener('pointerdown', second, true); window.removeEventListener('pointerdown', anew, true); window.removeEventListener('blur', lost)
      box.removeEventListener('touchmove', hold)
    }
  }, [])
  // Near the top or bottom the book goes by.
  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    placeGhost()
    let frame = requestAnimationFrame(function step() {
      const box = scroller.current
      if (box && press.current?.left) {
        const r = box.getBoundingClientRect(), { y } = pointer.current
        const into = y < r.top + NEAR_END ? y - r.top - NEAR_END : y > r.bottom - NEAR_END ? y - r.bottom + NEAR_END : 0
        if (into) {
          const before = box.scrollTop
          box.scrollTop += Math.max(-SCROLL_STEP, Math.min(SCROLL_STEP, (into / NEAR_END) * SCROLL_STEP))
          if (box.scrollTop !== before) latest.current.follow()
        }
      }
      frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [dragging])

  // ---- Presses and keys ----
  const acts = useRef<TileActions>(null)
  const act: TileActions = {
    press(e, index) {
      if (wasDrag.current && e.detail) return // a drag's own click; a key's has no detail
      if (e.shiftKey) tickTo(index)
      else if (e.ctrlKey || e.metaKey) toggle(index)
      else { guardPress(e); onGo(pages[index].id) }
    },
    tick(e, index) { setActiveId(pages[index].id); if (e.shiftKey) tickTo(index); else toggle(index) },
    down(e, index) {
      wasDrag.current = false
      if (e.button !== 0 || !e.isPrimary || press.current) return
      const p: Press = { id: e.pointerId, index, finger: isFinger(e), x: e.clientX, y: e.clientY, dragging: false, left: false }
      pointer.current = { x: e.clientX, y: e.clientY }
      if (p.finger) p.timer = setTimeout(() => { if (press.current === p) { latest.current.begin(p); latest.current.follow() } }, HOLD_MS)
      press.current = p
    },
    // Holding a page takes it up; no menu then.
    menu(e) { if (press.current?.finger || mainlyTouch()) e.preventDefault() },
    focused(index) { if (pages[index].id !== activeId) setActiveId(pages[index].id) },
  }
  const nowActs = useRef(act)
  useLayoutEffect(() => { nowActs.current = act })
  // The same functions throughout, so that a tile is drawn again only for what changed about it.
  acts.current ??= {
    press: (e, i) => nowActs.current.press(e, i), tick: (e, i) => nowActs.current.tick(e, i), down: (e, i) => nowActs.current.down(e, i), focused: (i) => nowActs.current.focused(i), menu: (e) => nowActs.current.menu(e),
  }

  function onListKey(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || dragging) return
    const mod = e.altKey || e.ctrlKey || e.metaKey
    if (mod && !e.shiftKey && /^Arrow(Left|Right|Up|Down)$/.test(e.key)) {
      e.preventDefault()
      focusActive.current = true
      moveBy(e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1, active)
      return
    }
    if (mod) return
    if (e.key === ' ') { e.preventDefault(); if (!e.repeat) { if (e.shiftKey) tickTo(active); else toggle(active) } return }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (!e.repeat) askDelete(active); return }
    const to = stepIn(grid, active, e.key, count, Math.max(1, Math.floor(room.height / grid.rowH)))
    if (to === null) return
    e.preventDefault()
    if (e.shiftKey) tickTo(to, (chosenSet.has(pages[active].id) ? indexOf.get(lastTicked.current ?? '') : undefined) ?? active)
    focusActive.current = true
    setActiveId(pages[to].id)
    show(to)
  }
  const onKey = useRef<(e: globalThis.KeyboardEvent) => void>(() => {})
  useLayoutEffect(() => {
    onKey.current = (e) => {
      if (asking || press.current?.dragging || !(e.ctrlKey || e.metaKey) || e.altKey || isTyping(e.target) || !dialogOpen()) return
      const k = e.key.toLowerCase()
      if (k === 'z') { e.preventDefault(); (e.shiftKey ? again : takeBack)() } else if (k === 'y') { e.preventDefault(); again() }
    }
  })
  useEffect(() => {
    const listen = (e: globalThis.KeyboardEvent) => onKey.current(e)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])
  const escape = () => {
    if (asking) return
    // The button or finger may still be down: nothing comes of letting go.
    if (press.current) { wasDrag.current = true; letGo(false) } else if (chosen.length) choose([]); else { guardPress(); onClose() }
  }
  // A key held down acts once, so that it doesn't press what the first press opened. Before the dialog's own Escape.
  useLayoutEffect(() => {
    const once = (e: globalThis.KeyboardEvent) => {
      if (e.repeat && (/^(Enter| |Escape|Delete)$/.test(e.key) || (e.key.startsWith('Arrow') && (e.altKey || e.ctrlKey || e.metaKey))) && !(isTyping(e.target) && e.key === 'Delete')) { e.preventDefault(); e.stopImmediatePropagation() }
    }
    window.addEventListener('keydown', once, true)
    return () => window.removeEventListener('keydown', once, true)
  }, [])

  // ---- What is drawn ----
  const [from, to] = pagesInRows(grid, seen.first, seen.last, count)
  const inSight = pages.slice(from, to).map((_, i) => from + i)
  // The page with the keys, and the one a finger holds, are always there: a finger's touch ends with what it is on.
  for (const i of [active, drag ? indexOf.get(pages[drag.first]?.id) ?? -1 : -1]) if (i >= 0 && !inSight.includes(i)) inSight.push(i)
  inSight.sort((a, b) => a - b)
  const about = useMemo(() => {
    let last: number | undefined
    return pages.map((p, i) => {
      const tag = p.day !== undefined && p.day !== last ? p.day : null
      if (p.day !== undefined) last = p.day
      const pair = whyStays(book, p.id) === null ? withPartnersAt(book, i) : null
      return { stays: whyStays(book, p.id), mate: pair, dayTag: tag }
    })
  }, [pages]) // eslint-disable-line react-hooks/exhaustive-deps
  const spreads = [...new Set(inSight.map((i) => Math.floor((i + 1) / 2)))]

  const landing = drag?.gap ? (movePages([...drag.ids], pages[drag.gap.index]?.id ?? null)(book) === book ? 'Stays where it is' : `Lands after page ${drag.gap.index}`) : drag ? (drag.out ? 'Let go here to leave it where it was' : 'Stays where it is') : null
  const hint = touch || mainlyTouch() ? 'Press a page to go to it. To move pages, tick them, or hold one and drag it.' : 'Press a page to go to it. To move, copy or delete pages, tick them, or drag a page to its new place.'
  const selection = chosen.length ? `${numbersText(chosenAt).replace(/^p/, 'P')} selected` : null
  const button = (label: string, icon: ReactNode, onClick: () => void, name = label, danger = false) => (
    <button type="button" className={cx('tb-bar__btn', danger && 'tb-bar__btn--danger')} aria-label={name === label ? undefined : name} title={name} aria-disabled={!chosen.length || undefined} onClick={onClick}>{icon}<span>{label}</span></button>
  )
  const { start, end } = bodyOf(pages)

  return (
    <>
      <Modal labelledBy="tb-pages-title" className="tb-pages" backdropClassName="tb-pages-backdrop" data-testid="pages-view" onClose={escape} returnFocusTo={returnFocusTo}>
        <div className="tb-pages__in" data-dragging={dragging || undefined} onFocus={(e) => { hadFocus.current = e.target }}>
          <header className="tb-pages__head">
            <IconButton label="Close" icon={<X />} onClick={(e) => { guardPress(e); onClose() }} />
            <h2 id="tb-pages-title">All pages <span className="tb-muted">{count}</span></h2>
            <IconButton data-beside="size" label="Smaller pages" icon={<ZoomOut />} disabled={cols >= mostCols(room.width)} onClick={() => setWanted(cols + 1)} />
            <IconButton data-beside="size" label="Larger pages" icon={<ZoomIn />} disabled={cols <= 1} onClick={() => setWanted(cols - 1)} />
            <IconButton data-beside="undo" label="Undo" title="Undo (Ctrl/Cmd+Z)" icon={<Undo2 />} disabled={!canUndo} onClick={takeBack} />
            <IconButton data-beside="undo" label="Redo" title="Redo (Ctrl/Cmd+Shift+Z)" icon={<Redo2 />} disabled={!canRedo} onClick={again} />
          </header>
          {order && <p className="tb-pages__order">Not in the order of the days</p>}
          <div ref={scroller} className="tb-pages__scroll" onScroll={look}>
            <span id="tb-pages-keys" hidden>Enter goes to the page, Space selects it. Arrow keys go from page to page; with Alt they move the page.</span>
            <div className="tb-pages__book" style={{ height: grid.height }}>
              {spreads.map((s) => {
                const pair = [2 * s - 1, 2 * s].filter((i) => i >= 0 && i < count), p = placeOf(grid, pair[0])
                return <div key={s} className="tb-pages__spread" data-pair={pair.length > 1 || undefined} style={{ width: pair.length * grid.w, height: grid.h, transform: `translate(${p.x}px, ${p.y}px)` }} />
              })}
              <ul aria-label="Pages of the book" onKeyDown={onListKey}>
                {inSight.map((i) => {
                  const p = pages[i]
                  return <Tile key={p.id} page={p} book={book} index={i} count={count} {...placeOf(grid, i)} w={grid.w} h={grid.h} under={under} on={chosenSet.has(p.id)} lifted={!!drag?.ids.has(p.id)}
                    current={p.id === current} stop={i === active} stays={about[i].stays} mate={about[i].mate} dayTag={about[i].dayTag} queue={queue.current!} act={acts.current!} />
                })}
              </ul>
              {drag?.gap && <div className="tb-pages__mark" data-testid="drop-mark" data-before={drag.gap.index} style={{ height: grid.h, transform: `translate(${drag.gap.x}px, ${drag.gap.y}px)` }} />}
            </div>
          </div>
          <footer className="tb-pages__foot">
            <div className="tb-pages__say">
              <p role="status" data-testid="pages-said">{landing ?? said ?? selection ?? <span className="tb-hint">{hint}</span>}</p>
              {between.length > chosen.length && <Button size="sm" onClick={() => choose(between)}>Those between</Button>}
              {chosen.length > 0 && <Button size="sm" variant="ghost" onClick={() => { choose([]); focusActive.current = true }}>Clear</Button>}
            </div>
            <div role="toolbar" aria-label="Selected pages" className="tb-pages__acts">
              {button('Earlier', <ArrowLeft />, () => moveBy(-1), 'Move earlier')}
              {button('Later', <ArrowRight />, () => moveBy(1), 'Move later')}
              {button('Move to…', <ArrowLeftRight />, () => { if (target()) ask('place') })}
              {button('Duplicate', <Copy />, duplicate)}
              {button('Add page', <FilePlus2 />, add, 'Add page after')}
              {button('Delete', <Trash2 />, () => askDelete(), 'Delete', true)}
            </div>
          </footer>
        </div>
        {drag && (
          <div ref={ghost} className="tb-pages__ghost" aria-hidden="true">
            <div style={{ width: grid.w, height: grid.h }}><Small page={pages[drag.first]} book={book} index={drag.first} scale={grid.w / book.trim.w} /></div>
            {drag.ids.size > 1 && <span>{drag.ids.size}</span>}
          </div>
        )}
      </Modal>
      {asking === 'delete' && goes.length > 0 && (
        <ConfirmDialog title={`Delete ${numbersText(goesAt)}?`} confirmLabel={goes.length === 1 ? 'Delete page' : 'Delete pages'} onConfirm={remove} onCancel={() => { setAsking(null); askedFrom.current?.focus() }}
          message={`${goes.length === 1 ? 'The page' : `The ${pagesText(goes.length)}`} and everything on ${goes.length === 1 ? 'it is' : 'them are'} removed. The book stays a multiple of 4 pages (blank notes pages are added or dropped at the end). You can undo it.`} />
      )}
      {asking === 'place' && spots && (
        <PlaceForm many={chosen.length} from={start + 1} to={Math.max(start + 1, end - chosen.length + 1)} now={spots.first + 1} returnFocusTo={askedFrom} onCancel={() => setAsking(null)} onEnd={() => { setAsking(null); move(chosen, null) }}
          onPlace={(n) => { setAsking(null); const place = placeForNumber(book, chosen, n); if (place !== undefined) move(chosen, place) }} />
      )}
    </>
  )
}

/** The index of the other half of the panorama a page is half of. */
function withPartnersAt(b: Book, index: number): number | null {
  if (!b.pages[index].elements.some((e) => e.type === 'photo' && e.panorama)) return null
  const other = withPartners(b, [b.pages[index].id]).find((id) => id !== b.pages[index].id)
  return other === undefined ? null : b.pages[index + 1]?.id === other ? index + 1 : index - 1
}

/** Which page the first of the pages is to become. */
function PlaceForm({ many, from, to, now, onPlace, onEnd, onCancel, returnFocusTo }: { many: number; from: number; to: number; now: number; onPlace(n: number): void; onEnd(): void; onCancel(): void; returnFocusTo: RefObject<HTMLElement | null> }) {
  const [text, setText] = useState(String(now))
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => { field.current?.focus(); field.current?.select() }, [])
  const n = /^\s*\d+\s*$/.test(text) ? Number(text) : NaN, ok = n >= from && n <= to
  return (
    <Modal labelledBy="tb-place-title" className="tb-pages__place" onClose={onCancel} returnFocusTo={returnFocusTo}>
      <h2 id="tb-place-title">{many === 1 ? 'Move the page' : `Move the ${many} pages`}</h2>
      <form onSubmit={(e) => { e.preventDefault(); if (ok) onPlace(n) }}>
        <label className="tb-editor__field">
          <span>{many === 1 ? 'Make it page' : 'Make the first of them page'}</span>
          <input ref={field} type="number" inputMode="numeric" className="tb-input" min={from} max={to} value={text} aria-invalid={!ok} aria-describedby="tb-place-range" onChange={(e) => setText(e.target.value)} />
        </label>
        {ok || !text.trim() ? <p id="tb-place-range" className="tb-hint">From {from}, the first after the dedication, to {to}.</p> : <p id="tb-place-range" role="alert" className="tb-pick__error">Choose a number from {from} to {to}.</p>}
        <div className="tb-row">
          <Button onClick={() => onPlace(from)}>To the start</Button>
          <Button onClick={onEnd}>To the end</Button>
        </div>
        <div className="tb-dialog-actions">
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="primary" type="submit" aria-disabled={!ok}>Move</Button>
        </div>
      </form>
    </Modal>
  )
}
