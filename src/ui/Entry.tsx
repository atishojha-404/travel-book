// What comes first: the landing page for someone new, or the app. The app is a part of its own, so that the landing page
// is there quickly; it is fetched behind it, and Make your book then answers at once.
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import { loadPart } from '../platform/latePart'
import { START, firstScreen, noteStarted, type First } from './firstScreen'
import { Button, Callout } from './kit'
import { Landing } from './landing/Landing'

type Part = ComponentType<{ onAbout?(): void }>
interface Props { first?: () => First | Promise<First>; load?: () => Promise<Part>; reload?: () => void }

const loadApp = () => loadPart(import('./AppPart'), 'the app').then((m) => m.AppPart)
const FAILED = 'The app could not be loaded. Check your internet connection, then try again.'
/** A script that did not come is not always asked for again by the browser, but a page loaded anew asks. */
const reloadAtStart = () => { history.replaceState(null, '', START); location.reload() }
const idle = (f: () => void) => { if ('requestIdleCallback' in window) requestIdleCallback(f, { timeout: 2000 }); else setTimeout(f, 300) }

export function Entry({ first = firstScreen, load = loadApp, reload = reloadAtStart }: Props) {
  const [asked] = useState(first)
  const [view, setView] = useState<First | null>(typeof asked === 'string' ? asked : null)
  const [App, setApp] = useState<Part | null>(null)
  const [failed, setFailed] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  /** The person went from one screen to the other: the focus goes along. */
  const went = useRef(false)

  const part = useRef<Promise<void> | null>(null)
  const get = useCallback(() => { part.current ??= load().then((A) => setApp(() => A), () => setFailed(true)) }, [load])
  useEffect(() => { if (typeof asked !== 'string') void asked.then(setView) }, [asked])
  useEffect(() => {
    if (view === 'start') { if (location.hash === START) history.replaceState(null, '', location.pathname + location.search); get() }
    else if (view === 'landing') idle(get)
  }, [view, get])

  const go = (to: First) => { went.current = true; if (to === 'start') noteStarted(); setView(to) }
  const shown = view === 'start' && App ? 'start' : 'landing'
  useEffect(() => {
    if (!went.current) return
    window.scrollTo(0, 0)
    const h = root.current?.querySelector('h1')
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }) }
  }, [shown])

  if (!view) return null
  if (view === 'start' && App) return <div ref={root} style={{ display: 'contents' }}><App onAbout={() => go('landing')} /></div>
  const problem = view === 'start' && failed ? FAILED : null
  // Someone who has used the app before does not get the landing page in between.
  if (view === 'start' && !went.current) return problem && <div className="tb-land-wait"><Callout tone="error" role="alert"><p>{problem}</p><Button size="sm" onClick={reload}>Try again</Button></Callout></div>
  return <div ref={root} style={{ display: 'contents' }}><Landing onStart={() => go('start')} starting={view === 'start' && !problem} failed={problem} onRetry={reload} /></div>
}
