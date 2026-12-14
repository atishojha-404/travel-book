// Draw mode's layer over one page: it sits above the page's elements (so nothing underneath is selected or moved),
// takes the pointer with a crosshair and touch-action none (a finger draws instead of scrolling), and turns one drag
// into one stroke in page mm, clamped to the trim. Only one pointer draws at a time. The live line is drawn here; the
// book changes only on pointerup (onStroke). Cancel, unmount or leaving draw mode drops the unfinished line.
import { useRef, useState, type PointerEvent } from 'react'
import type { StrokeMm } from '../../core/doodle'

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
  const origin = useRef({ left: 0, top: 0 }) // the layer's client position, read once per stroke
  const [live, setLive] = useState<number[] | null>(null)

  /** Adds a client point as page mm, clamped to the trim; non-finite coordinates are dropped. */
  function add(cx: number, cy: number) {
    const x = (cx - origin.current.left) / scale, y = (cy - origin.current.top) / scale
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    pts.current.push(Math.min(trim.w, Math.max(0, x)), Math.min(trim.h, Math.max(0, y)))
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.stopPropagation() // the page's own press (deselect, choose the active page) is not for drawing
    if (active.current !== null) return // a second finger while one draws
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen' && e.button !== 0) return
    e.preventDefault()
    active.current = e.pointerId
    pts.current = []
    try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch { /* synthetic pointer */ }
    const r = e.currentTarget.getBoundingClientRect()
    origin.current = { left: r.left, top: r.top }
    add(e.clientX, e.clientY)
    setLive(pts.current.slice())
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerId !== active.current) return
    let events: { clientX: number; clientY: number }[] = []
    try { events = e.nativeEvent.getCoalescedEvents?.() ?? [] } catch { /* not offered */ }
    if (!events.length) events = [e]
    for (const c of events) add(c.clientX, c.clientY)
    setLive(pts.current.slice())
  }

  function end(e: PointerEvent<HTMLDivElement>, commit: boolean) {
    if (e.pointerId !== active.current) return
    active.current = null
    const done = pts.current
    pts.current = []
    setLive(null)
    if (commit && done.length) onStroke(pageId, { color, widthMm, pts: done })
  }

  return (
    <div data-testid="draw-layer" data-page-id={pageId} className="tb-draw__layer"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={(e) => end(e, true)} onPointerCancel={(e) => end(e, false)}
      onLostPointerCapture={(e) => end(e, false)}>
      {live && (
        <svg className="tb-draw__live" width="100%" height="100%" aria-hidden="true">
          <path d={livePath(live, scale)} fill="none" stroke={color} strokeWidth={widthMm * scale} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  )
}
