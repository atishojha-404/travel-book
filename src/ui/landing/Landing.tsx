// The page new visitors meet first: what the app makes, and the way in. It knows nothing of the app itself, which is
// fetched behind it (see Entry).
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { BookOpen, ShieldCheck } from 'lucide-react'
import { CreditsLink } from '../CreditsLink'
import { Button, Callout } from '../kit'
import { installFonts } from '../render/fonts'
import { AUTHOR } from './author'
import { Book3D, type BookHandle } from './Book3D'
import './landing.css'
import { SAMPLE_FACES } from './samplePages'
import { STEPS } from './steps'
import { layoutOf, useBookScroll, useLean, type Layout } from './useBookScroll'

const LABEL = 'A travel book that opens and turns its pages: photos, a day with a map, stickers and tickets, a page for a friend, and a picture across two pages'
const CALM = '(prefers-reduced-motion: reduce)'
const useCalm = () => useSyncExternalStore((f) => { const m = window.matchMedia?.(CALM); m?.addEventListener('change', f); return () => m?.removeEventListener('change', f) }, () => !!window.matchMedia?.(CALM).matches)
const useLayout = (page: { current: HTMLElement | null }) => useSyncExternalStore((f) => { window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, (): Layout => {
  const { clientWidth: w, clientHeight: h } = document.documentElement
  return layoutOf({ w, h, header: page.current?.querySelector('header')?.offsetHeight ?? 57, rem: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 })
})

export interface LandingProps {
  onStart(): void
  /** The button was pressed, and the app is still on its way. */
  starting: boolean
  /** Why it did not come. */
  failed: string | null
  onRetry(): void
  /** It is being tried again. */
  retrying?: boolean
  author?: typeof AUTHOR
}

export function Landing({ onStart, starting, failed, onRetry, retrying = false, author = AUTHOR }: LandingProps) {
  const page = useRef<HTMLDivElement>(null), book = useRef<BookHandle>(null)
  const calm = useCalm(), layout = useLayout(page)
  /** A book of its own for every part, which lies still, instead of the one that turns. */
  const still = calm || layout === 'apart'
  // The bar is as high as its words need. What stays below it has to know (--bar in landing.css).
  useLayoutEffect(() => {
    const root = page.current!, bar = root.querySelector('header')!
    const say = () => root.style.setProperty('--bar', `${bar.offsetHeight}px`)
    const size = new ResizeObserver(say)
    say(); size.observe(bar)
    return () => size.disconnect()
  }, [])
  useBookScroll(book, page, !still)
  useLean(book, !still)
  useEffect(installFonts, [])
  const part = (n: number, words: ReactNode, more = '') => (
    <section key={n} data-part={n} className={`tb-land__part${more}`}>
      {still && <div className="tb-land__stage"><Book3D at={n} faces={SAMPLE_FACES} label={n === 0 ? LABEL : ''} /></div>}
      <div className="tb-land__words">{words}</div>
    </section>
  )
  const make = (size: 'md' | 'lg') => (
    <Button variant="primary" size={size} icon={<BookOpen />} aria-busy={starting} onClick={starting ? undefined : onStart}>{starting ? 'Opening…' : 'Make your book'}</Button>
  )
  return (
    <div ref={page} className={`tb-land${layout === 'beside' ? '' : ' tb-land--above'}${still ? ' tb-land--still' : ''}`} data-testid="landing">
      <header className="tb-land__top">
        <p className="tb-wordmark">Travel Book</p>
        {make('md')}
        {failed && <Callout tone="error" role="alert"><p>{failed}</p><Button size="sm" aria-busy={retrying} onClick={onRetry}>Try again</Button></Callout>}
      </header>
      <main className="tb-land__main">
        {!still && <div className="tb-land__stage"><Book3D ref={book} at={0} faces={SAMPLE_FACES} label={LABEL} /></div>}
        <div className="tb-land__parts">
          {part(0, <>
            <h1>Your trip, as a real book</h1>
            <p>Turn your trip photos into a diary you can print, with a copy for every friend.</p>
            {make('lg')}
            <p className="tb-land__safe"><ShieldCheck className="tb-icon" aria-hidden="true" /> Your photos never leave your device</p>
          </>, ' tb-land__part--end')}
          {STEPS.map((s, i) => part(i + 1, <><h2>{s.title}</h2><p>{s.text}</p></>))}
          {part(STEPS.length + 1, <>
            <h2>Your next book starts with one trip</h2>
            {make('lg')}
            <ul className="tb-land__facts"><li>Free</li><li>No account</li><li>Works without internet once it is on your device</li></ul>
          </>, ' tb-land__part--end')}
        </div>
      </main>
      <footer className="tb-land__foot">
        <p>Designed and developed by {author.website ? <a href={author.website} target="_blank" rel="noopener noreferrer">{author.name}</a> : author.name}</p>
        <CreditsLink />
      </footer>
    </div>
  )
}
