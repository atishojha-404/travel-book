// Who gets the landing page: only people the browser knows nothing of. For all others it would be in the way, or look as
// if their book were gone. So whenever that can't be known, the start screen comes.
import { inOwnWindow } from '../offline/install'
import { appScope } from '../offline/room'
import { hasAutosaves } from '../platform/store'
import { hasTrips } from '../platform/trips'
import { readBack } from './comeBack'

const KEY = 'travel-book-started'
/** The address that goes past the landing page. */
export const START = '#start'

/** Make your book was pressed here, or the app has been used. */
export function noteStarted(): void { try { localStorage.setItem(KEY, '1') } catch { /* then it is looked up at each visit */ } }
const wasNoted = (): boolean => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }

export type First = 'landing' | 'start'
interface World {
  hash: string
  ownWindow: boolean
  /** An export had the page reloaded (see comeBack). */
  back: boolean
  noted: boolean
  hasBook(): Promise<boolean>
  /** The app is kept here for use without internet. Its worker has to hear from the app that a new version works. */
  hasWorker(): Promise<boolean>
  waitMs: number
}
const real = (): World => ({
  hash: location.hash, ownWindow: inOwnWindow(), back: !!readBack(), noted: wasNoted(), waitMs: 1000,
  hasBook: async () => (await Promise.all([hasTrips(), hasAutosaves()])).includes(true),
  // Another site above this one may have a worker of its own.
  hasWorker: async () => (await navigator.serviceWorker?.getRegistration(appScope()))?.scope === appScope(),
})

/** At once, not as a promise, wherever nothing has to be looked up: then nothing flashes. */
export function firstScreen(world: Partial<World> = {}): First | Promise<First> {
  const w = { ...real(), ...world }
  if (w.hash === START || w.ownWindow || w.back || w.noted) return 'start'
  const known = Promise.all([w.hasBook(), w.hasWorker()]).then((has): First => {
    if (!has.includes(true)) return 'landing'
    noteStarted()
    return 'start'
  })
  return Promise.race([known, new Promise<First>((ok) => setTimeout(() => ok('start'), w.waitMs))]).catch((): First => 'start')
}
