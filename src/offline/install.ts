// Installing the app: whether this browser can, and whether it is the browser's or the person's to do.
import { useSyncExternalStore } from 'react'

/**
 * maybe: the browser offers it at some point (or has it installed already, which it does not say). button: it can be
 * done now. hint: the person does it, from the browser's own menu. no: not here, or this is the installed app.
 */
export type InstallState = 'no' | 'maybe' | 'button' | 'hint'

interface Chance extends Event { prompt(): Promise<unknown>; userChoice: Promise<unknown> }

export interface InstallOptions {
  events: EventTarget
  /** The browser tells when the app can be installed (Chrome, Edge, Android). */
  offers: boolean
  userAgent: string
  touchPoints: number
  /** This is the installed app's own window. */
  standalone: boolean
}
export type Install = ReturnType<typeof createInstall>

export function createInstall({ events, offers, userAgent, touchPoints, standalone }: InstallOptions) {
  // An iPad calls itself a Mac, but no Mac has a touchscreen.
  const apple = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)
  let chance: Chance | null = null
  const listeners = new Set<() => void>()
  const set = (c: Chance | null) => { chance = c; for (const f of listeners) f() }
  if (!standalone && offers) {
    // It stays with the button: the browser puts up no question of its own.
    events.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(e as Chance) })
    events.addEventListener('appinstalled', () => set(null))
  }
  return {
    state: (): InstallState => (standalone ? 'no' : chance ? 'button' : offers ? 'maybe' : apple ? 'hint' : 'no'),
    subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } },
    /** Straight from a press. A chance can be used once; after a no the browser may give another. */
    async install(): Promise<void> {
      const c = chance
      if (!c) return
      try { await c.prompt(); await c.userChoice } catch { /* the browser thought better of it */ }
      if (chance === c) set(null)
    },
  }
}

/** Whether the app runs in its own window, without a browser's buttons for going back and loading anew. */
export const inOwnWindow = (): boolean => typeof window !== 'undefined'
  && ((typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) || !!(navigator as { standalone?: boolean }).standalone)

// Made as the app loads: the browser gives its one sign early.
export const install: Install = createInstall({
  events: typeof window === 'undefined' ? new EventTarget() : window,
  offers: typeof window !== 'undefined' && 'onbeforeinstallprompt' in window,
  userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent, touchPoints: typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints ?? 0,
  standalone: inOwnWindow(),
})

export const useInstall = (i: Install): InstallState => useSyncExternalStore(i.subscribe, i.state)
