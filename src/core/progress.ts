// Progress model for opening a trip folder: pure helpers, no UI. The phases carry fixed weights so the bar moves
// steadily from listing through reading to thumbnails.
export type OpenPhase = 'listing' | 'reading' | 'comparing' | 'thumbnails' | 'done'

export interface OpenProgress {
  phase: OpenPhase
  done: number
  total: number | null // null while the count is still unknown
  phaseStartedAt: number // ms
  failures: number
}

export const PHASE_WEIGHTS: Record<'listing' | 'reading' | 'thumbnails', number> = { listing: 5, reading: 15, thumbnails: 80 }

/** The phase as a step of the way: comparing photos is a short part of reading, and moves only its own count. */
export const stepOf = (phase: Exclude<OpenPhase, 'done'>) => (phase === 'comparing' ? 'reading' : phase)

const ORDER = ['listing', 'reading', 'thumbnails'] as const

/** 0..100 across all phases, or null while the listing total is still unknown (indeterminate). */
export function overallPercent(p: OpenProgress): number | null {
  if (p.phase === 'done') return 100
  if (p.phase === 'listing' && p.total === null) return null
  if (p.phase === 'comparing') return PHASE_WEIGHTS.listing
  let base = 0
  for (const ph of ORDER) {
    if (ph === p.phase) break
    base += PHASE_WEIGHTS[ph]
  }
  const fraction = p.total === null ? 0 : p.total === 0 ? 1 : Math.min(1, p.done / p.total) // an empty phase is complete
  return base + PHASE_WEIGHTS[p.phase] * fraction
}

/** Seconds left in the current phase from the rate so far; null when too little data to guess. */
export function timeLeft(p: OpenProgress, now: number): number | null {
  const elapsed = now - p.phaseStartedAt
  if (p.total === null || p.done < 5 || elapsed < 3000) return null
  const rate = p.done / elapsed // items per ms
  return Math.max(0, (p.total - p.done) / rate / 1000)
}

export const count = (n: number): string => n.toLocaleString()

/** "12 found" while the total is unknown, otherwise "40 / 100". */
export function countText(p: OpenProgress): string {
  return p.total === null ? `${count(p.done)} found` : `${count(p.done)} / ${count(p.total)}`
}

/** The finished header status, for screen readers (sighted users see a check): "8 files read, 2 unreadable". */
export function doneSummary(files: number, unreadable: number): string {
  return `${count(files)} ${files === 1 ? 'file' : 'files'}${unreadable ? `, ${count(unreadable)} could not be read` : ' read'}`
}

export function formatTimeLeft(seconds: number): string {
  if (seconds < 60) return 'less than a minute'
  if (seconds < 90) return 'about 1 min'
  return `about ${Math.round(seconds / 60)} min`
}

/** Delivers at most one value per `ms`, always the latest; flush() delivers a pending value at once. */
export function throttled<T>(fn: (v: T) => void, ms: number): { push(v: T): void; flush(): void } {
  let pending: { v: T } | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let last = -Infinity
  const deliver = () => {
    if (timer) { clearTimeout(timer); timer = null }
    if (!pending) return
    const { v } = pending
    pending = null
    last = Date.now()
    fn(v)
  }
  return {
    push(v) {
      pending = { v }
      if (timer) return
      const wait = last + ms - Date.now()
      if (wait <= 0) deliver()
      else timer = setTimeout(deliver, wait)
    },
    flush: deliver,
  }
}
