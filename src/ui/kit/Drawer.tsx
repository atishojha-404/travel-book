// A panel for phones and tablets: it comes from the bottom or the side and takes its room beside the content, never
// over it. Not a dialog: what it is about stays in use, and the app keeps its shortcuts.
import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { dialogOpen, isTyping } from '../keys'
import { IconButton } from './Button'

/** How far (px) the grip is pulled for the drawer to change. */
const PULL_PX = 48

export interface DrawerProps {
  title: string
  from: 'bottom' | 'side'
  /** Starts tall. */
  tall?: boolean
  onClose(): void
  /** Focused again when the drawer goes while the focus is in it. */
  returnFocusTo?: RefObject<HTMLElement | null>
  /** Told when it has become taller or shorter. */
  onResize?(): void
  children?: ReactNode
}

export function Drawer({ title, from, tall: startTall = false, onClose, returnFocusTo, onResize, children }: DrawerProps) {
  const titleId = useId()
  const box = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null)
  const [tall, setTall] = useState(startTall)
  const pull = useRef<number | null>(null)
  const latest = useRef({ onClose, returnFocusTo, onResize })
  useLayoutEffect(() => { latest.current = { onClose, returnFocusTo, onResize } })

  useLayoutEffect(() => {
    const el = box.current
    heading.current?.focus({ preventScroll: true })
    return () => { if (el?.contains(document.activeElement)) latest.current.returnFocusTo?.current?.focus() }
  }, [])
  useEffect(() => { latest.current.onResize?.() }, [tall])

  // In the capture phase, so that Escape closes the drawer and does not also deselect what it is about.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || dialogOpen()) return
      const t = e.target instanceof Element ? e.target : null
      if (t?.closest('[data-own-escape]') || (isTyping(t) && !box.current?.contains(t))) return
      e.preventDefault()
      e.stopPropagation()
      latest.current.onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const down = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    pull.current = e.clientY
    try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch { /* synthetic pointer */ }
  }
  const up = (e: PointerEvent<HTMLElement>) => {
    if (pull.current === null) return
    const dy = e.clientY - pull.current
    pull.current = null
    if (dy <= -PULL_PX) setTall(true)
    else if (dy >= PULL_PX) { if (tall) setTall(false); else onClose() }
  }

  return (
    <section ref={box} role="region" aria-labelledby={titleId} data-from={from} data-tall={tall && from === 'bottom' ? '' : undefined} className="tb-drawer">
      {from === 'bottom' && <div aria-hidden="true" className="tb-drawer__grip" onPointerDown={down} onPointerUp={up} onPointerCancel={() => { pull.current = null }} />}
      <div className="tb-drawer__head">
        <h2 ref={heading} id={titleId} tabIndex={-1}>{title}</h2>
        {from === 'bottom' && <IconButton label={tall ? 'Make shorter' : 'Make taller'} icon={tall ? <ChevronDown /> : <ChevronUp />} onClick={() => setTall(!tall)} />}
        <IconButton label={`Close ${title}`} title="Close" icon={<X />} onClick={onClose} />
      </div>
      <div className="tb-drawer__body">{children}</div>
    </section>
  )
}
