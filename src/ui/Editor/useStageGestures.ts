// Watches fingers on the pages before anything under them does, and says what they mean: a tap, a swipe to another
// page, moving the view, or zooming with two of them. A drag of the selected element, of its handles and of the pen is left to them. Mouse and
// pen are left alone altogether, and while a pen is down fingers count for nothing.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { isFinger } from '../touch'
import { CANCEL, CLICK_MS, EDGE, TAP_SLOP, ZOOM_LEAST, clampZoom, swipeOf } from './gestures'

interface Options {
  /** What scrolls. */
  stage: RefObject<HTMLElement | null>
  /** What the pages lie on; it is moved under a swiping finger. */
  sheet: RefObject<HTMLElement | null>
  /** 1 is fitted to the screen. */
  zoom: number
  /** A finger draws. */
  drawing: boolean
  onTap(target: Element): void
  onSwipe(dir: 1 | -1): void
  /** Whether there is a page that way. */
  canTurn(dir: 1 | -1): boolean
  /** Two fingers have zoomed to `z`: what was at `from` when they began is now at `to` (client px). */
  onZoom(z: number, from: Point, to: Point): void
}

export interface Point { x: number; y: number }

interface One {
  id: number
  x0: number; y0: number; t0: number
  target: Element
  /** `theirs`: what it is on takes care of it. `dead`: it does nothing until it is lifted. */
  doing: 'wait' | 'swipe' | 'pan' | 'theirs' | 'dead'
  /** Where the view was, and the finger, when it began to move it. */
  from: { x: number; y: number; left: number; top: number }
}

interface Two { a: number; b: number; at: Map<number, Point>; apart: number; from: Point }
const between = (t: Two): Point => { const a = t.at.get(t.a)!, b = t.at.get(t.b)!; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
const apart = (t: Two): number => { const a = t.at.get(t.a)!, b = t.at.get(t.b)!; return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
/** How far a page with nothing beyond it follows a finger, of the finger's way. */
const HELD = 1 / 3

export function useStageGestures(options: Options): void {
  const latest = useRef(options)
  useLayoutEffect(() => { latest.current = options })

  useEffect(() => {
    const stage = latest.current.stage.current
    if (!stage) return
    let one: One | null = null, two: Two | null = null
    /** When a finger last tapped the pages, until its click has come. */
    let tapped: { t: number; x: number; y: number } | null = null
    /** The pen that is down. */
    let pen: number | null = null
    /** The fingers that are down, and where. */
    const glass = new Map<number, Point>()
    /** Whether the last press here was a finger's: its long press opens no menu. */
    let byFinger = false

    const settleSheet = () => {
      const s = latest.current.sheet.current
      if (!s?.style.transform) return
      s.style.transform = s.style.transformOrigin = ''
    }

    const down = (e: PointerEvent) => {
      byFinger = isFinger(e)
      if (e.pointerType === 'pen') {
        // The hand that holds it may rest on the screen, and often gets there first.
        pen = e.pointerId
        if (glass.size) window.dispatchEvent(new Event(CANCEL))
        return
      }
      if (byFinger && pen !== null) { e.stopPropagation(); return }
      if (!byFinger || !(e.target instanceof Element)) return
      if (e.isPrimary) { glass.clear(); one = null; two = null } // the first finger down: an earlier one's end was never told
      glass.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (glass.size > 1) {
        // What the first was doing is over, and what the others are on is not told of them.
        e.stopPropagation()
        if (glass.size > 2 || !one) return
        const first = one.id
        window.dispatchEvent(new Event(CANCEL))
        two = { a: first, b: e.pointerId, at: glass, apart: 1, from: { x: 0, y: 0 } }
        two.apart = apart(two); two.from = between(two)
        return
      }
      const theirs = latest.current.drawing || !!e.target.closest('[data-selected]:not([data-locked])')
      one = {
        id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, target: e.target, doing: theirs ? 'theirs' : 'wait',
        from: { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop },
      }
    }

    /** Shows the pages as zoomed and moved, without laying them out again until the fingers are lifted. */
    const stretch = (t: Two) => {
      const s = latest.current.sheet.current
      if (!s) return
      const { zoom } = latest.current, to = between(t), k = clampZoom((zoom * apart(t)) / t.apart) / zoom
      s.style.transform = ''
      const r = s.getBoundingClientRect()
      s.style.transformOrigin = `${t.from.x - r.left}px ${t.from.y - r.top}px`
      s.style.transform = `translate(${to.x - t.from.x}px, ${to.y - t.from.y}px) scale(${k})`
    }

    const move = (e: PointerEvent) => {
      if (glass.has(e.pointerId)) glass.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (two) { if (e.pointerId === two.a || e.pointerId === two.b) stretch(two); return }
      if (!one || e.pointerId !== one.id) return
      const { zoom, sheet, canTurn } = latest.current
      const dx = e.clientX - one.x0, dy = e.clientY - one.y0
      if (one.doing === 'wait') {
        if (Math.hypot(dx, dy) < TAP_SLOP) return
        // By the pages, not by what scrolls: at Fit a sticker or a handle over the edge is no reason not to turn them.
        const wider = zoom > 1 ? stage.scrollWidth > stage.clientWidth + 1 : (sheet.current?.offsetWidth ?? 0) > stage.clientWidth, taller = stage.scrollHeight > stage.clientHeight + 1
        const along = Math.abs(dx) > Math.abs(dy)
        const atEdge = one.x0 < EDGE || one.x0 > window.innerWidth - EDGE
        one.doing = zoom === 1 && along && !wider ? (atEdge ? 'dead' : 'swipe') : wider || taller ? 'pan' : 'dead'
        one.from = { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop }
      }
      if (one.doing === 'pan') {
        stage.scrollLeft = one.from.left - (e.clientX - one.from.x)
        stage.scrollTop = one.from.top - (e.clientY - one.from.y)
      } else if (one.doing === 'swipe' && sheet.current && !calm()) {
        sheet.current.style.transform = `translateX(${dx * (canTurn(dx < 0 ? 1 : -1) ? 1 : HELD)}px)`
      }
    }

    const end = (e: PointerEvent) => {
      if (e.pointerId === pen) pen = null
      if (two && (e.pointerId === two.a || e.pointerId === two.b)) {
        const t = two, { zoom, onZoom } = latest.current
        two = null // the finger left over does nothing until it is lifted too
        settleSheet()
        const z = clampZoom((zoom * apart(t)) / t.apart)
        if (e.type !== 'pointercancel') onZoom(z < ZOOM_LEAST ? 1 : z, t.from, between(t))
      }
      glass.delete(e.pointerId)
      if (!one || e.pointerId !== one.id) return
      const was = one
      one = null
      settleSheet()
      if (e.type === 'pointercancel') return
      if (was.doing === 'wait') { tapped = { t: e.timeStamp, x: e.clientX, y: e.clientY }; latest.current.onTap(was.target) }
      else if (was.doing === 'swipe') {
        const dir = swipeOf(e.clientX - was.x0, e.clientY - was.y0, e.timeStamp - was.t0)
        if (dir && latest.current.canTurn(dir)) latest.current.onSwipe(dir)
      }
    }
    // Without this a browser may still take a quick drag for a fling, and swallow the tap after it, on Undo for one.
    const ours = (e: TouchEvent) => { if (e.cancelable && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault() }
    const menu = (e: Event) => { if (byFinger && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault() }
    /** Drops whatever fingers are doing, for a second one, a pen, or a turn of the device. */
    const drop = () => { one = two = null; settleSheet() }
    // A tap's click comes after what the tap has done, and goes to whatever is under the finger by then: a button of a
    // bar that has just come up, such as Delete. It is not for that.
    const click = (e: MouseEvent) => {
      // `detail` is 0 for a click that no finger made: a key's, or a screen reader's.
      const ofTap = tapped !== null && e.detail > 0 && e.timeStamp - tapped.t < CLICK_MS && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 2 * TAP_SLOP
      tapped = null
      if (ofTap && e.target instanceof Node && !stage.contains(e.target)) { e.preventDefault(); e.stopPropagation() }
    }
    const newPress = () => { tapped = null }

    stage.addEventListener('pointerdown', down, true)
    stage.addEventListener('contextmenu', menu)
    stage.addEventListener('touchmove', ours, { passive: false })
    // On the window: what a finger went down on may be gone before it is lifted.
    window.addEventListener('pointerdown', newPress, true)
    window.addEventListener('click', click, true)
    window.addEventListener(CANCEL, drop)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', end, true)
    window.addEventListener('pointercancel', end, true)
    return () => {
      stage.removeEventListener('pointerdown', down, true)
      stage.removeEventListener('contextmenu', menu)
      stage.removeEventListener('touchmove', ours)
      window.removeEventListener('pointerdown', newPress, true)
      window.removeEventListener('click', click, true)
      window.removeEventListener(CANCEL, drop)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', end, true)
      window.removeEventListener('pointercancel', end, true)
      settleSheet()
    }
  }, [])
}
