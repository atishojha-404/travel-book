// How the screens are laid out: by the room the app has, never by the name of the device. `wide` is the laptop layout.
// Components ask useArrangement(); the styles read data-size and data-sideways on <html>.
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { isTyping } from './keys'

export type Size = 'wide' | 'medium' | 'small'
export interface Arrangement { size: Size; sideways: boolean }

export const WIDE_W = 1200
export const MEDIUM_W = 700
export const SHORT_H = 500

const WIDE: Arrangement = { size: 'wide', sideways: true }

/** The arrangement for a window of w x h CSS px; a size that cannot be measured is wide. */
export function arrangementFor(w: number, h: number): Arrangement {
  if (!(w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h))) return WIDE
  const size: Size = w < MEDIUM_W || h < SHORT_H ? 'small' : w < WIDE_W ? 'medium' : 'wide'
  return { size, sideways: w > h }
}

/** Wide without a provider, so a component shown by itself has the laptop layout. */
export const ArrangementContext = createContext<Arrangement>(WIDE)
export const useArrangement = (): Arrangement => useContext(ArrangementContext)

/** The layout's size. A phone's window.innerWidth grows while anything sticks out of the page, so it is only for where the layout has none (tests). */
const windowSize = () => {
  const { clientWidth, clientHeight } = document.documentElement
  return { w: clientWidth || window.innerWidth, h: clientHeight || window.innerHeight }
}

export function ArrangementProvider({ children }: { children: ReactNode }) {
  const [at, setAt] = useState(() => { const { w, h } = windowSize(); return arrangementFor(w, h) })

  useLayoutEffect(() => {
    let last = windowSize()
    const measure = () => {
      const now = windowSize()
      // Less height at the same width while a field is typed in is the on-screen keyboard, not another shape of screen.
      if (now.w === last.w && now.h < last.h && isTyping(document.activeElement)) return
      last = now
      const next = arrangementFor(now.w, now.h)
      setAt((a) => (a.size === next.size && a.sideways === next.sideways ? a : next))
    }
    // Once the focus has left the field, unless it goes to another, where the keyboard stays.
    const later = (e: FocusEvent) => { if (!isTyping(e.relatedTarget)) queueMicrotask(measure) }
    measure()
    window.addEventListener('resize', measure)
    document.addEventListener('focusout', later)
    return () => { window.removeEventListener('resize', measure); document.removeEventListener('focusout', later) }
  }, [])

  useLayoutEffect(() => {
    const { dataset } = document.documentElement
    dataset.size = at.size
    if (at.sideways) dataset.sideways = ''
    else delete dataset.sideways
  }, [at])

  return <ArrangementContext.Provider value={at}>{children}</ArrangementContext.Provider>
}
