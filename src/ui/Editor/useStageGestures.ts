// Watches fingers on the pages before anything under them does, and says what they mean: a tap, a swipe to another
// page, or moving the view. A drag of the selected element, of its handles and of the pen is left to them. Mouse and
// pen are left alone altogether.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { isFinger } from '../touch'
import { EDGE, TAP_SLOP, swipeOf } from './gestures'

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
}

interface One {
  id: number
  x0: number; y0: number; t0: number
  target: Element
  /** `theirs`: what it is on takes care of it. `dead`: it does nothing until it is lifted. */
  doing: 'wait' | 'swipe' | 'pan' | 'theirs' | 'dead'
  /** Where the view was, and the finger, when it began to move it. */
  from: { x: number; y: number; left: number; top: number }
}

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
/** How far a page with nothing beyond it follows a finger, of the finger's way. */
const HELD = 1 / 3

export function useStageGestures(options: Options): void {
  const latest = useRef(options)
  useLayoutEffect(() => { latest.current = options })

  useEffect(() => {
    const stage = latest.current.stage.current
    if (!stage) return
    let one: One | null = null
    /** Whether the last press here was a finger's: its long press opens no menu. */
    let byFinger = false

    const settleSheet = () => {
      const s = latest.current.sheet.current
      if (!s?.style.transform) return
      s.style.transform = ''
    }

    const down = (e: PointerEvent) => {
      byFinger = isFinger(e)
      if (!byFinger || !(e.target instanceof Element)) return
      if (e.isPrimary) one = null // the first finger down: an earlier one's end was never told
      if (one) return
      const theirs = latest.current.drawing || !!e.target.closest('[data-selected]:not([data-locked])')
      one = {
        id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, target: e.target, doing: theirs ? 'theirs' : 'wait',
        from: { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop },
      }
    }

    const move = (e: PointerEvent) => {
      if (!one || e.pointerId !== one.id) return
      const { zoom, sheet, canTurn } = latest.current
      const dx = e.clientX - one.x0, dy = e.clientY - one.y0
      if (one.doing === 'wait') {
        if (Math.hypot(dx, dy) < TAP_SLOP) return
        const wider = stage.scrollWidth > stage.clientWidth + 1, taller = stage.scrollHeight > stage.clientHeight + 1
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
      if (!one || e.pointerId !== one.id) return
      const was = one
      one = null
      settleSheet()
      if (e.type === 'pointercancel') return
      if (was.doing === 'wait') latest.current.onTap(was.target)
      else if (was.doing === 'swipe') {
        const dir = swipeOf(e.clientX - was.x0, e.clientY - was.y0, e.timeStamp - was.t0)
        if (dir && latest.current.canTurn(dir)) latest.current.onSwipe(dir)
      }
    }
    const menu = (e: Event) => { if (byFinger) e.preventDefault() }

    stage.addEventListener('pointerdown', down, true)
    stage.addEventListener('contextmenu', menu)
    // On the window: what a finger went down on may be gone before it is lifted.
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', end, true)
    window.addEventListener('pointercancel', end, true)
    return () => {
      stage.removeEventListener('pointerdown', down, true)
      stage.removeEventListener('contextmenu', menu)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', end, true)
      window.removeEventListener('pointercancel', end, true)
      settleSheet()
    }
  }, [])
}
