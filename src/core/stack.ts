// The order of a page whose own things the app makes anew: what a person put behind them stays behind.
import type { Element } from './model'

/** What the app calls it by: the same thing made again has the same. */
const kindOf = (e: Element): string => `${e.type} ${'role' in e ? e.role ?? '' : ''} ${e.type === 'text' ? e.part ?? '' : ''}`
const saysOf = (e: Element): string => (e.type === 'text' ? e.text : e.type === 'photo' ? e.photoId : '')

/** For each of `old`, the place in `fresh` of what stands for it now: itself, else one that shows the same, else the next of its kind. */
function standIns(old: readonly Element[], fresh: readonly Element[]): Map<Element, number> {
  const out = new Map<Element, number>(), taken = new Set<number>()
  const same: ((a: Element, z: Element) => boolean)[] = [(a, z) => a.id === z.id, (a, z) => kindOf(a) === kindOf(z) && saysOf(a) === saysOf(z), (a, z) => kindOf(a) === kindOf(z)]
  for (const is of same) {
    for (const e of old) {
      const i = out.has(e) ? -1 : fresh.findIndex((f, j) => !taken.has(j) && is(e, f))
      if (i >= 0) { out.set(e, i); taken.add(i) }
    }
  }
  return out
}

/**
 * `els` with `fresh`, in the app's order, in place of those that are the app's. Each of the person's things stays behind all
 * it was behind, as near as it can be to what it was on; one that nothing of the app's was in front of stays on top.
 */
export function renewed(els: readonly Element[], isApps: (e: Element) => boolean, fresh: readonly Element[]): Element[] {
  const now = standIns(els.filter(isApps), fresh)
  // From the top down: how much of `fresh` may be behind each.
  const under = new Map<Element, number>()
  let most = fresh.length
  for (let i = els.length - 1, covered = false; i >= 0; i--) {
    const e = els[i]
    if (isApps(e)) { covered = true; most = Math.min(most, now.get(e) ?? most); continue }
    const on = els.slice(0, i).reduce((n, o) => Math.max(n, (now.get(o) ?? -1) + 1), 0)
    if (covered) most = Math.min(most, on)
    under.set(e, most)
  }
  const own = [...under].reverse()
  return [...fresh, null].flatMap((f, i) => [...own.filter(([, n]) => n === i).map(([e]) => e), ...(f ? [f] : [])])
}

/** What the id of a copied stamp ends in: a stamp has no role to lose, and the crew page's would be taken for the app's. */
const OWN = '.copy'
export const ownStampId = (id: string): string => id + OWN
export const isOwnStamp = (e: Element): boolean => e.type === 'stamp' && e.id.endsWith(OWN)
