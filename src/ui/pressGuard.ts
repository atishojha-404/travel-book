// When a press opens or closes something that covers the screen, or puts something else in its own place, the rest of that
// press belongs to it: the second half of a double click or double tap, or a key still held down, must not reach what has
// come under it.

import { isTyping } from './keys'

/** A second press this soon (ms) and this near (px) to the first is part of it. */
const SOON_MS = 500, NEAR = 30
const PRESSES = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click', 'dblclick', 'contextmenu'] as const

const stop = (e: Event) => { if (e.cancelable) e.preventDefault(); e.stopImmediatePropagation() }

let end: (() => void) | null = null

/**
 * Call with the click that opens or closes it, or with nothing when a key did. With `keyTwice` a quick second Enter or
 * Space is kept from the page too: for where the focus goes to another button at once, which that would press.
 */
export function guardPress(click?: { detail: number; clientX: number; clientY: number }, { keyTwice = false } = {}): void {
  end?.()
  let until = performance.now() + SOON_MS
  const pressed = !!click?.detail
  // A press kept from the page is kept from it to its end, however long it is held.
  let down = false
  const onPress = (e: Event) => {
    const at = e instanceof MouseEvent ? e : (e as TouchEvent).changedTouches[0]
    // Enter, Space and assistive tools send a click that counts no presses: it is one of its own.
    if (!at || !pressed || (e.type === 'click' && !(e as MouseEvent).detail)) return
    const starts = e.type === 'pointerdown' || e.type === 'mousedown' || e.type === 'touchstart'
    const near = Math.hypot(at.clientX - click.clientX, at.clientY - click.clientY) <= NEAR
    if (starts) down = near && performance.now() < until
    if (down) {
      stop(e)
      until = performance.now() + SOON_MS
      // The press ends with its click, and the double click that comes with that.
      if (e.type === 'click') setTimeout(() => { down = false })
    } else if (starts || performance.now() >= until) finish()
  }
  let second = false
  const onKey = (e: KeyboardEvent) => {
    if (pressed) return
    second = keyTwice && !e.repeat && (e.key === 'Enter' || e.key === ' ') && !isTyping(e.target) && performance.now() < until
    if (e.repeat || second) stop(e); else finish()
  }
  const finish = () => {
    for (const type of PRESSES) window.removeEventListener(type, onPress, true)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('keyup', up, true)
    if (end === finish) end = null
  }
  const up = (e: KeyboardEvent) => {
    if (pressed) return
    // Firefox presses a button on Space's key up, whatever the key down did.
    if (second) stop(e)
    if (!keyTwice || performance.now() >= until) finish()
  }
  for (const type of PRESSES) window.addEventListener(type, onPress, { capture: true, passive: false })
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('keyup', up, true)
  end = finish
}
