// The height the on-screen keyboard covers. Phones and tablets lay it over the page rather than telling the layout.
import { useLayoutEffect, useState } from 'react'

/** Less than this is a browser bar that hides, not a keyboard. */
const LEAST_PX = 100

export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0)
  useLayoutEffect(() => {
    const v = window.visualViewport
    if (!v) return
    const measure = () => {
      const covered = v.scale > 1.01 ? 0 : Math.round((document.documentElement.clientHeight || window.innerHeight) - v.height)
      setInset(covered < LEAST_PX ? 0 : Math.max(0, covered - Math.round(v.offsetTop)))
    }
    measure()
    v.addEventListener('resize', measure)
    v.addEventListener('scroll', measure)
    return () => { v.removeEventListener('resize', measure); v.removeEventListener('scroll', measure) }
  }, [])
  return inset
}
