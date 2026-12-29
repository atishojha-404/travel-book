// Going through the photos one by one, keeping or skipping each. What was decided is kept in the book: a mark on the
// photo (`PhotoRef.decided`), and whether it is in is `picks`, as for every other photo. So a photo not decided yet
// keeps the app's choice, and where one left off is simply the first photo without the mark.
import { correctedTime, groupByDay, type MediaItem } from './media'
import { MAX_GOAL, MIN_GOAL, type Book, type PhotoRef } from './model'
import type { Op } from './ops'
import { hamming, isNearDup, isRejectedPhoto, pickerOf, pickPhotos, qualityScore, type Features, type Whose } from './score'
import { laterStarts, personOf } from './whose'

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

const sure = (p: PhotoRef): PhotoRef => {
  if (!p.unsure) return p
  const { unsure: _was, ...rest } = p
  void _was
  return rest
}
/** The picks of which it isn't known whether the person or the app made them (see noteUnsure). */
const unsureIn = (book: Book): string[] => {
  const noted = new Set(book.photos.filter((p) => p.unsure && !p.decided && !p.setDay).map((p) => p.id))
  return noted.size ? book.picks.filter((id) => noted.has(id)) : []
}
export const hasUnsure = (book: Book): boolean => unsureIn(book).length > 0

/**
 * Notes of the picks (`among` these) that nothing is known of that they may be the person's. For a book from before
 * decisions were noted: once it has one, nothing else tells it from those in which all others are the app's.
 */
export const noteUnsure = (b: Book, among: readonly string[] = b.picks): Book => {
  const ids = new Set(among), picked = new Set(b.picks)
  let changed = false
  const photos = b.photos.map((p) => {
    if (p.unsure || p.decided || p.setDay || !ids.has(p.id) || !picked.has(p.id)) return p
    changed = true
    return { ...p, unsure: true as const }
  })
  return changed ? { ...b, photos } : b
}

/** Keeps (true) or skips (false) photos, as one edit. The same book when that is how they stand already. */
export const decidePhotos = (choices: ReadonlyMap<string, boolean>): Op => (b) => {
  const add = new Set([...choices].filter(([, keep]) => keep).map(([id]) => id))
  let marked = false
  const photos = b.photos.map((p) => {
    if (p.decided || !choices.has(p.id)) return p
    marked = true
    return { ...sure(p), decided: true as const }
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

/** The app's choice of `perDay` photos a day at most, around what is settled. `keepUnsure`: so are the picks that may be the person's; else they are replaced like its own. */
export const rePick = (items: MediaItem[], feats: Map<string, Features>, perDay: number, { keepUnsure = false } = {}): Op => (b) => {
  const settled = settledIn(b), kept = new Set(keepUnsure ? unsureIn(b) : [])
  for (const id of kept) settled.set(id, true)
  const picks = pickPhotos(items, feats, b.cameraOffsetsMin, perDay, settled), have = new Set(picks)
  // One that was kept stays also while it has no day.
  const photos = b.photos.some((p) => p.unsure && !kept.has(p.id)) ? b.photos.map((p) => (kept.has(p.id) ? p : sure(p))) : b.photos
  return { ...b, photos, picks: [...picks, ...b.picks.filter((id) => settled.get(id) && !have.has(id))] }
}

/** Whether anything was decided in this book, or a goal set: so it was not last edited before there were such things. */
export const begun = (book: Book): boolean => !!book.choosing || book.photos.some((p) => p.decided)

/**
 * Who counted as a person when the app picked: those named today, nobody, or only the first of them, as `Book.folders`
 * is in the order they were named in. Only one way where nobody is. Names taken away since can't be told.
 */
function everNamed(items: MediaItem[], { folders = [] }: Book): Whose[] {
  const today: Whose = (i) => i.from ?? ''
  if (!items.some(today)) return [today]
  const first = folders.slice(1).map((_, k): Whose => { const names = folders.slice(0, k + 1); return (i) => personOf(i.relPath, names)?.path ?? '' })
  return [today, () => '', ...first]
}

/**
 * How far the picks that are not in `settled` are from what the app would pick at `n` a day, around those that are (or
 * before they were); null where there are no such picks.
 */
function distance(items: MediaItem[], feats: Map<string, Features>, book: Book, settled: Map<string, boolean>): ((n: number) => number) | null {
  const picked = new Set(book.picks), offsets = book.cameraOffsetsMin
  const own = (i: MediaItem) => picked.has(i.id) && !settled.has(i.id)
  // Days without any may have been emptied, or be new.
  const some = groupByDay(items, offsets).filter((d) => d.date !== 'undated' && d.items.some(own)).flatMap((d) => d.items), loose = some.filter(own).length
  if (!loose) return null
  const off = (picks: string[]) => { const free = picks.filter((id) => !settled.has(id)), same = free.filter((id) => picked.has(id)).length; return free.length + loose - 2 * same }
  const around = pickerOf(some, feats, offsets, settled), plain = pickerOf(some, feats, offsets), ways = everNamed(some, book)
  return (n) => Math.min(...ways.flatMap((whose) => [off(around(n, whose)), off(plain(n, whose)) + 0.5]))
}

/**
 * How many a day (from `lo` to `hi`) the app's own picks in the book were made at, as nearly as they tell: the number
 * that would pick the most like them around what was decided (or else did before that), nearest to `guess`. Picks that
 * may be the person's are asked only where the app's own don't tell: there are none, or they fit several numbers. It is
 * `guess` too where nothing was decided or neither are left.
 * All of them, or those that may be the person's, are held against the photos there were when they were picked: a
 * friend's that came later may be better, and would push them out at any number.
 */
export function perDayOf(items: MediaItem[], feats: Map<string, Features>, book: Book, guess: number, [lo, hi]: readonly [number, number]): number {
  const settled = settledIn(book)
  if (!settled.size) return guess
  const unsure = unsureIn(book), then = new Set(unsure.length ? unsure : book.picks.filter((id) => !settled.has(id)))
  const later = laterStarts(book, new Set(items.map((i) => i.id)), then)[0]
  const came = new Set(later === undefined ? [] : book.photos.slice(later).map((p) => p.id))
  const all = distance(came.size ? items.filter((i) => !came.has(i.id)) : items, feats, book, settled)
  if (!all) return guess
  const own = unsure.length ? distance(items, feats, book, new Map([...settled, ...unsure.map((id) => [id, true] as const)])) : null
  let best = guess, least = [Infinity, Infinity]
  for (const n of Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).sort((a, b) => Math.abs(a - guess) - Math.abs(b - guess))) {
    const d = [own?.(n) ?? 0, all(n)]
    if (d[0] < least[0] || (d[0] === least[0] && d[1] < least[1])) { best = n; least = d }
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
  const pickPlain = pickerOf(items, feats, offsets), pickAround = pickerOf(items, feats, offsets, settled)
  return everNamed(items, book).every((whose) => {
    const plain = new Set(pickPlain(perDay, whose)), around = new Set(pickAround(perDay, whose))
    return loose.some((id) => !plain.has(id) && !around.has(id)) || [...plain].some((id) => around.has(id) && !settled.has(id) && !picked.has(id))
  })
}
