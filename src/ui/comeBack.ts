// After a reload that an export asked for: which trip was open, so that it opens at the Export screen again. Noted for
// this window only, and for one time. A trip kept in the browser is opened by itself; a folder only the person can open.
const KEY = 'travel-book-back'

export interface Back { /** The trip's folder key. */ key: string; /** Its id, when the browser keeps it. */ trip?: string }

export function noteBack(back: Back): void { try { sessionStorage.setItem(KEY, JSON.stringify(back)) } catch { /* then it starts as always */ } }
export function forgetBack(): void { try { sessionStorage.removeItem(KEY) } catch { /* there is none */ } }
export function readBack(): Back | null {
  try {
    const b = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<Back> | null
    return typeof b?.key === 'string' ? { key: b.key, ...(typeof b.trip === 'string' ? { trip: b.trip } : {}) } : null
  } catch { return null }
}
