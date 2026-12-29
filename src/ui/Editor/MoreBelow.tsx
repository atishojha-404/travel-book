// On a phone held sideways the bar of the selected thing scrolls above Delete and Done. Where the last button in sight ends
// just there nothing would tell that more follow: this arrow does, until the end is reached. It only shows; it takes no press.
import { ChevronDown } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useArrangement } from '../arrangement'

/** First in the bar's foot (`tb-bar__end`). */
export function MoreBelow() {
  const { size, sideways } = useArrangement(), scrolls = size === 'small' && sideways
  const at = useRef<HTMLSpanElement>(null)
  const [more, setMore] = useState(false)
  const look = useRef(() => {
    const bar = at.current?.closest('.tb-bar')
    if (bar) setMore(bar.scrollHeight - bar.clientHeight - bar.scrollTop > 2)
  }).current
  // The bar's buttons change with what is selected and with the first touch.
  useLayoutEffect(look)
  useEffect(() => {
    const bar = at.current?.closest('.tb-bar')
    if (!scrolls || !bar) return
    bar.addEventListener('scroll', look, { passive: true })
    const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(look) : null
    sized?.observe(bar)
    return () => { bar.removeEventListener('scroll', look); sized?.disconnect() }
  }, [scrolls, look])
  return <span ref={at} aria-hidden="true" className="tb-bar__more">{scrolls && more && <span data-testid="more-below"><ChevronDown /></span>}</span>
}
