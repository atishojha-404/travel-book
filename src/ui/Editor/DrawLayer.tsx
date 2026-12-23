// Draw mode's layer over one page: it sits above the page's elements (so nothing underneath is selected or moved),
// takes the pointer with a crosshair and touch-action none (a finger draws instead of scrolling), and turns one drag
// into one stroke in page mm, clamped to the trim. Only one pointer draws at a time; useStageGestures says when two
// fingers zoom instead, and keeps a palm away while a pen draws. The live line is drawn here; the
// book changes only on pointerup (onStroke). Cancel, unmount or leaving draw mode drops the unfinished line. Only the
// primary button draws (a pen's tip and a finger report it too), so a pen's barrel or eraser button does nothing.
// If the pointer could not be captured, a release anywhere in the window still ends the stroke.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { StrokeMm } from '../../core/doodle'
import { CANCEL } from './gestures'

interface Props {
  pageId: string
  /** px per mm */
  scale: number
  trim: { w: number; h: number }
  color: string
  widthMm: number
  onStroke(pageId: string, s: StrokeMm): void
}

/** A live path in page px through flat x,y mm points; one point is a dot (zero-length line, round cap). */
function livePath(pts: number[], scale: number): string {
  if (pts.length < 2) return ''
  let d = `M${pts[0] * scale} ${pts[1] * scale}`
  if (pts.length === 2) return d + 'l0 0'
  for (let i = 2; i < pts.length; i += 2) d += `L${pts[i] * scale} ${pts[i + 1] * scale}`
  return d
}

export function DrawLayer({ pageId, scale, trim, color, widthMm, onStroke }: Props) {
  const active = useRef<number | null>(null)
  const pts = useRef<number[]>([])
  const [live, setLive] = useState<number[] | null>(null)

  /** Adds client points as page mm, clamped to the trim; non-finite coordinates are dropped. The layer's position is
   * read for each event, so a scroll mid-stroke does not shift the line. */
  function add(layer: HTMLElement, points: { clientX: number; clientY: number }[]) {
    const r = layer.getBoundingClientRect()
    for (const p of points) {
      const x = (p.clientX - r.left) / scale, y = (p.clientY - r.top) / scale
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      pts.current.push(Math.min(trim.w, Math.max(0, x)), Math.min(trim.h, Math.max(0, y)))
    }
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.stopPropagation() // the page's own press (deselect, choose the active page) is not for drawing
    if (active.current !== null) return // a second finger while one draws
    if (e.button !== 0) return // the primary button, a pen's tip or a finger; not a pen's barrel or eraser button
    e.preventDefault()
    active.current = e.pointerId
    pts.current = []
    try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch { /* synthetic pointer */ }
    add(e.currentTarget, [e])
    setLive(pts.current.slice())
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerId !== active.current) return
    let events: { clientX: number; clientY: number }[] = []
    try { events = e.nativeEvent.getCoalescedEvents?.() ?? [] } catch { /* not offered */ }
    if (!events.length) events = [e]
    add(e.currentTarget, events)
    setLive(pts.current.slice())
  }

  function end(pointerId: number, commit: boolean) {
    if (pointerId !== active.current) return
    active.current = null
    const done = pts.current
    pts.current = []
    setLive(null)
    if (commit && done.length) onStroke(pageId, { color, widthMm, pts: done })
  }

  // Without capture (it can throw) a release off the layer never reaches it: end the stroke from the window instead,
  // as the layer would with capture. With capture the layer has already ended it, so this does nothing.
  const latestEnd = useRef(end)
  useLayoutEffect(() => { latestEnd.current = end })
  useEffect(() => {
    const up = (e: globalThis.PointerEvent) => latestEnd.current(e.pointerId, true)
    const cancel = (e: globalThis.PointerEvent) => latestEnd.current(e.pointerId, false)
    // A second finger, or a pen after a palm: the line so far was not meant.
    const drop = () => { if (active.current !== null) latestEnd.current(active.current, false) }
    window.addEventListener(CANCEL, drop)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    return () => { window.removeEventListener(CANCEL, drop); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel) }
  }, [])

  return (
    <div data-testid="draw-layer" data-page-id={pageId} className="tb-draw__layer"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={(e) => end(e.pointerId, true)} onPointerCancel={(e) => end(e.pointerId, false)}
      onLostPointerCapture={(e) => end(e.pointerId, false)}>
      {live && (
        <svg className="tb-draw__live" width="100%" height="100%" aria-hidden="true">
          <path d={livePath(live, scale)} fill="none" stroke={color} strokeWidth={widthMm * scale} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  )
}
