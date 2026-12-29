// Going through the photos one by one, keeping or skipping each. What was decided is kept in the book: a mark on the
// photo (`PhotoRef.decided`), and whether it is in is `picks`, as for every other photo. So a photo not decided yet
// keeps the app's choice, and where one left off is simply the first photo without the mark.
import { correctedTime, groupByDay, type MediaItem } from './media'
import { MAX_GOAL, MIN_GOAL, type Book } from './model'
import type { Op } from './ops'
import { hamming, isNearDup, isRejectedPhoto, pickerOf, pickPhotos, qualityScore, type Features } from './score'

type Day = ReturnType<typeof groupByDay>[number]

/** The most alike photos asked about at once: as many as there are number keys. */
export const GROUP_MAX = 9
/** No photo of a group may differ from its first by more bits than this, however alike each is to the one before. */
const DRIFT_MAX = 12

/** Photos of one day to be decided together: alike ones, or a single one. */
export interface ChoiceStep { key: string; ids: string[]; date: string; day: number }
export interface AlikeGroup extends Omit<ChoiceStep, 'key'> { /** Dark, blown out, tiny, or a screenshot. */ poor: boolean }

/**
 * All photos, the alike ones of each day together, and at the end those without a day (`date` 'undated'), each by itself.
 * Doesn't depend on what was decided.
 */
export function alikeGroups(days: readonly Day[], feats: ReadonlyMap<string, Features>, offsets: Record<string, number>): AlikeGroup[] {
  const out: AlikeGroup[] = []
  for (const { date, day, items } of days) {
    if (date === 'undated') { out.push(...items.map(({ id }) => ({ ids: [id], date, day, poor: false }))); continue }
    const groups: { poor: boolean; members: { id: string; t: number | null; f: Features | null }[] }[] = []
    for (const item of items) {
      const f = feats.get(item.id) ?? null
      const one = { id: item.id, t: correctedTime(item, offsets)?.getTime() ?? null, f }, poor = !!f && isRejectedPhoto(item, f)
      const home = f && groups.findLast(({ poor: p, members }) => {
        const first = members[0].f
        return p === poor && first && hamming(first.dhash, f.dhash) <= DRIFT_MAX && members.some((m) => m.f && isNearDup({ t: m.t, f: m.f }, { t: one.t, f }))
      })
      if (home) home.members.push(one)
      else groups.push({ poor, members: [one] })
    }
    for (const { poor, members } of groups) {
      // A long burst in even parts, so that none is left over by itself.
      const parts = Math.ceil(members.length / GROUP_MAX)
      for (let i = 0; i < parts; i++) {
        const ids = members.slice(Math.round((i * members.length) / parts), Math.round(((i + 1) * members.length) / parts)).map((m) => m.id)
        out.push({ ids, date, day, poor })
      }
    }
  }
  return out
}

/** The person's decisions and picks by photo id. Only photos the book knows can be decided on. */
function marks(book: Book) {
  const picked = new Set(book.picks), decided = new Map(book.photos.map((p) => [p.id, !!p.decided]))
  return { picked, decided, left: (id: string) => decided.get(id) === false, skipped: (id: string) => decided.get(id) === true && !picked.has(id) }
}

/**
 * What is still to be decided, or can be again: first by day, then the poor ones. A poor photo that is in the book is
 * asked with its day, so the poor ones left can be left out as a whole. One without a day is asked only when it was
 * skipped before it lost it.
 */
export function stepsToGo(groups: readonly AlikeGroup[], book: Book, which: 'left' | 'skipped' = 'left'): { days: ChoiceStep[]; poor: ChoiceStep[] } {
  const m = marks(book), days: ChoiceStep[] = [], poor: ChoiceStep[] = []
  const add = (to: ChoiceStep[], g: AlikeGroup, ids: string[]) => { if (ids.length) to.push({ key: ids.join('\n'), ids, date: g.date, day: g.day }) }
  for (const g of groups) {
    if (which === 'left' && g.date === 'undated') continue
    const ids = g.ids.filter(which === 'left' ? m.left : m.skipped)
    if (!g.poor) { add(days, g, ids); continue }
    add(days, g, ids.filter((id) => m.picked.has(id)))
    add(poor, g, ids.filter((id) => !m.picked.has(id)))
  }
  return { days, poor }
}

/** What to have chosen when a group is shown: what is in the book already, or else its best photo. */
export function bestOf(ids: readonly string[], feats: ReadonlyMap<string, Features>, book: Book): string[] {
  const picked = new Set(book.picks), already = ids.filter((id) => picked.has(id))
  if (already.length) return already
  const quality = (id: string) => { const f = feats.get(id); return f ? qualityScore(f) : -1 }
  return [ids.reduce((best, id) => (quality(id) > quality(best) ? id : best))]
}

export interface Standing {
  /** How many the person kept, skipped, and has not decided on: a photo that was decided on counts also when it has lost its day since. */
  kept: number; skipped: number; left: number
  /** How many days have photos, and how many photos have no day, kept ones too, but not those skipped. */
  days: number; undated: number
  /** How many were kept, by date; those without a day are not in it. */
  keptOn: ReadonlyMap<string, number>
  /** What else is in the book: the app's picks and the days (numbers) they are from, and how many were put on a day by hand and not looked at since. */
  others: { app: string[]; days: number[]; byHand: number }
}

/** `days` as the book has them now. */
export function howItStands(days: readonly Day[], book: Book): Standing {
  const m = marks(book), byHand = new Set(book.photos.filter((p) => p.setDay).map((p) => p.id))
  const keptOn = new Map<string, number>(), app: string[] = [], appDays: number[] = []
  let kept = 0, skipped = 0, left = 0, undated = 0, count = 0, hand = 0
  for (const { date, day, items } of days) {
    if (date === 'undated') {
      undated = items.filter((i) => !m.skipped(i.id)).length
      skipped += items.length - undated
      kept += items.filter((i) => m.decided.get(i.id) && m.picked.has(i.id)).length
      continue
    }
    count++
    for (const { id } of items) {
      if (m.skipped(id)) skipped++
      else if (m.decided.get(id)) { kept++; keptOn.set(date, (keptOn.get(date) ?? 0) + 1) }
      else if (m.left(id)) {
        left++
        if (!m.picked.has(id)) continue
        if (byHand.has(id)) hand++
        else { app.push(id); if (appDays.at(-1) !== day) appDays.push(day) }
      }
    }
  }
  return { kept, skipped, left, days: count, undated, keptOn, others: { app, days: appDays, byHand: hand } }
}

/** Keeps (true) or skips (false) photos, as one edit. The same book when that is how they stand already. */
export const decidePhotos = (choices: ReadonlyMap<string, boolean>): Op => (b) => {
  const add = new Set([...choices].filter(([, keep]) => keep).map(([id]) => id))
  let marked = false
  const photos = b.photos.map((p) => {
    if (p.decided || !choices.has(p.id)) return p
    marked = true
    return { ...p, decided: true as const }
  })
  for (const id of b.picks) add.delete(id)
  const out = b.picks.some((id) => choices.get(id) === false)
  if (!marked && !add.size && !out) return b
  return { ...b, ...(marked ? { photos } : {}), ...(add.size || out ? { picks: [...b.picks.filter((id) => choices.get(id) !== false), ...add] } : {}) }
}

/** Takes picks out of the book that nobody has looked at; they are still to be gone through. */
export const leaveOut = (ids: readonly string[]): Op => (b) => {
  const out = new Set(ids), picks = b.picks.filter((id) => !out.has(id))
  return picks.length === b.picks.length ? b : { ...b, picks }
}

export const clampGoal = (n: number): number => Math.min(MAX_GOAL, Math.max(MIN_GOAL, Math.round(n)))

/** How many photos are wanted. */
export const setGoal = (n: number): Op => (b) => {
  const goal = clampGoal(n)
  return b.choosing?.goal === goal ? b : { ...b, choosing: { ...b.choosing, goal } }
}

/** The goal was reached, and the person goes on: they are not told again. */
export const passGoal: Op = (b) => (!b.choosing || b.choosing.passed === b.choosing.goal ? b : { ...b, choosing: { ...b.choosing, passed: b.choosing.goal } })

/** The photos the app leaves alone, and whether they are in the book: those decided on, and those put on a day by hand. */
export function settledIn(book: Book): Map<string, boolean> {
  const picked = new Set(book.picks)
  return new Map(book.photos.filter((p) => p.decided || p.setDay).map((p) => [p.id, picked.has(p.id)]))
}

/** The app's choice of `perDay` photos a day at most, around what is settled. */
export const rePick = (items: MediaItem[], feats: Map<string, Features>, perDay: number): Op => (b) => {
  const settled = settledIn(b), picks = pickPhotos(items, feats, b.cameraOffsetsMin, perDay, settled), have = new Set(picks)
  // One that was kept stays also while it has no day.
  return { ...b, picks: [...picks, ...b.picks.filter((id) => settled.get(id) && !have.has(id))] }
}

/** Whether anything was decided in this book, or a goal set: so it was not last edited before there were such things. */
export const begun = (book: Book): boolean => !!book.choosing || book.photos.some((p) => p.decided)

/** With and without a place for each person: the picks may be from before a folder was named. Only one where nobody is. */
const fairOrNot = (items: MediaItem[]): boolean[] => (items.some((i) => i.from !== undefined) ? [true, false] : [true])

/**
 * How many a day (from `lo` to `hi`) the app's own picks in the book were made at, as nearly as they tell: the number
 * that would pick the most like them around what was decided (or else did before that), nearest to `guess`. That is the
 * answer too where nothing was decided or none of the app's picks are left.
 */
export function perDayOf(items: MediaItem[], feats: Map<string, Features>, book: Book, guess: number, [lo, hi]: readonly [number, number]): number {
  const settled = settledIn(book), picked = new Set(book.picks), offsets = book.cameraOffsetsMin
  const own = (i: MediaItem) => picked.has(i.id) && !settled.has(i.id)
  if (!settled.size) return guess
  // Days without any may have been emptied, or be new.
  const some = groupByDay(items, offsets).filter((d) => d.date !== 'undated' && d.items.some(own)).flatMap((d) => d.items), loose = some.filter(own).length
  if (!loose) return guess
  const off = (picks: string[]) => { const free = picks.filter((id) => !settled.has(id)), same = free.filter((id) => picked.has(id)).length; return free.length + loose - 2 * same }
  const ways = fairOrNot(some).map((fair) => ({ around: pickerOf(some, feats, offsets, settled, fair), plain: pickerOf(some, feats, offsets, undefined, fair) }))
  let best = guess, least = Infinity
  for (const n of Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).sort((a, b) => Math.abs(a - guess) - Math.abs(b - guess))) {
    const d = Math.min(...ways.flatMap(({ around, plain }) => [off(around(n)), off(plain(n)) + 0.5]))
    if (d < least) { best = n; least = d }
  }
  return best
}

/**
 * Whether a book has picks that are neither the app's at this many a day nor noted as decided: changed by hand in a
 * version of the app from before it was noted.
 */
export function untracked(items: MediaItem[], feats: Map<string, Features>, perDay: number, book: Book): boolean {
  if (begun(book)) return false
  const settled = settledIn(book), picked = new Set(book.picks), offsets = book.cameraOffsetsMin
  const loose = items.filter((i) => !settled.has(i.id) && picked.has(i.id)).map((i) => i.id)
  if (!loose.length) return false
  return fairOrNot(items).every((fair) => {
    const plain = new Set(pickerOf(items, feats, offsets, undefined, fair)(perDay)), around = new Set(pickerOf(items, feats, offsets, settled, fair)(perDay))
    return loose.some((id) => !plain.has(id) && !around.has(id)) || [...plain].some((id) => around.has(id) && !settled.has(id) && !picked.has(id))
  })
}
