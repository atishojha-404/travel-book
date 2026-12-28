import { useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { isTyping } from '../keys'
import { cx } from './cx'

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]'

/**
 * The open modals, innermost last: only the top one answers Escape. A nested Modal must open after its parent
 * (on a later interaction); one mounted in the same commit as its parent registers first and ends up underneath.
 */
const open: symbol[] = []

export interface ModalProps {
  /** The dialog's accessible name; or `labelledBy`, the id of its heading. */
  label?: string
  labelledBy?: string
  className?: string
  /** Extra class for the backdrop, e.g. a clear one for a panel whose changes show live behind it. */
  backdropClassName?: string
  /** Inline style for the backdrop, e.g. custom properties that place a panel. */
  backdropStyle?: CSSProperties
  onClose(): void
  /** Focused again when the dialog unmounts, if it is still in the document. */
  returnFocusTo?: RefObject<HTMLElement | null> | HTMLElement | null
  children?: ReactNode
  'data-testid'?: string
}

/**
 * A modal dialog: the box takes focus on open, Tab and Shift+Tab stay inside, Escape closes, and so does a
 * click on the backdrop that also started there (so dragging a slider out of the box does not close it). Escape
 * pressed inside an element marked `data-own-escape` is left to that element.
 */
export function Modal({ label, labelledBy, className, backdropClassName, backdropStyle, onClose, returnFocusTo, children, 'data-testid': testId }: ModalProps) {
  const box = useRef<HTMLDivElement>(null)
  // The latest callbacks, so the window listener and the unmount cleanup never see stale ones.
  const close = useRef(onClose)
  const returnTo = useRef(returnFocusTo)
  useLayoutEffect(() => { close.current = onClose; returnTo.current = returnFocusTo })
  const downOnBackdrop = useRef(false)

  useEffect(() => {
    box.current?.focus()
    return () => {
      const r = returnTo.current
      const el = r instanceof HTMLElement ? r : r?.current
      if (el?.isConnected) el.focus()
      // What Ctrl + A marked in here must not stand in for what is selected behind it.
      if (!isTyping(document.activeElement)) window.getSelection()?.removeAllRanges()
    }
  }, [])

  // On window, in the capture phase, so Escape closes the dialog wherever focus is and never reaches the page's own shortcuts.
  useEffect(() => {
    const me = Symbol('modal')
    open.push(me)
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || open[open.length - 1] !== me) return
      // Another modal dialog that is not a Modal (ConfirmDialog) holds focus: its Escape is its own.
      const active = document.activeElement
      if (active && box.current && !box.current.contains(active) && active.closest('[aria-modal="true"]')) return
      // A control inside that handles Escape itself (an open menu, an inline form) gets it, and the dialog stays.
      const target = e.target instanceof Element ? e.target : null
      if (target && box.current?.contains(target) && target.closest('[data-own-escape]')) return
      e.stopPropagation()
      close.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      const i = open.indexOf(me)
      if (i >= 0) open.splice(i, 1)
    }
  }, [])

  const trap = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !box.current) return
    const items = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    const first = items[0], last = items[items.length - 1]
    const active = document.activeElement as HTMLElement | null
    if (!first) { e.preventDefault(); return }
    if (!active || !items.includes(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus() }
    else if (e.shiftKey && active === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus() }
  }

  return (
    <div className={cx('tb-dialog-backdrop', backdropClassName)} style={backdropStyle} onKeyDown={trap}
      onPointerDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget }}
      onClick={(e) => {
        const started = downOnBackdrop.current
        downOnBackdrop.current = false
        if (started && e.target === e.currentTarget) onClose()
      }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} aria-labelledby={labelledBy}
        data-testid={testId} className={cx('tb-dialog', className)}>
        {children}
      </div>
    </div>
  )
}
