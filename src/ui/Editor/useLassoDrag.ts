// A box drawn on empty paper with the mouse or a pen selects what it touches. (A finger there turns the page or moves it.)
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { meets } from '../../core/arrange'
import { isPanoramaHalf } from '../../core/layout/panorama'
import type { Box, Page } from '../../core/model'
import { noteDragging, showLasso, type Lasso } from './dragStore'
import { DRAG_THRESHOLD_PX } from './ElementBox'
import { CANCEL } from './gestures'

export function useLassoDrag(scale: number, onDone: (pageId: string, ids: string[], add: boolean) => void): (e: ReactPointerEvent<HTMLElement>, page: Page, add: boolean) => void {
  const end = useRef<(() => void) | null>(null), done = useRef(onDone)
  useEffect(() => { done.current = onDone })
  useEffect(() => () => end.current?.(), [])
  return (e, page, add) => {
    end.current?.()
    const id = e.pointerId, x0 = e.clientX, y0 = e.clientY, r = e.currentTarget.getBoundingClientRect()
    let lasso: Lasso | null = null
    const move = (m: PointerEvent) => {
      if (m.pointerId !== id || (!lasso && Math.hypot(m.clientX - x0, m.clientY - y0) < DRAG_THRESHOLD_PX)) return
      const box: Box = { x: (Math.min(x0, m.clientX) - r.left) / scale, y: (Math.min(y0, m.clientY) - r.top) / scale, w: Math.abs(m.clientX - x0) / scale, h: Math.abs(m.clientY - y0) / scale }
      lasso = { pageId: page.id, box, on: page.elements.filter((el) => !isPanoramaHalf(el) && meets({ box, rotation: 0 }, el)) }
      noteDragging(true)
      showLasso(lasso)
    }
    const up = (u: PointerEvent) => {
      if (u.pointerId !== id) return
      const was = lasso
      stop()
      if (was && u.type === 'pointerup') done.current(page.id, was.on.map((el) => el.id), add)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener(CANCEL, stop)
      if (lasso) { noteDragging(false); showLasso(null) }
      lasso = null; end.current = null
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); window.addEventListener(CANCEL, stop)
    end.current = stop
  }
}
