// The day of a photo whose own data has none: set by hand (kept in the book, `PhotoRef.setDay`), read from its file
// name, or told by Google Photos in a file beside it (./google). This is the one place it is worked out; everything else reads `dated` through correctedTime, dayOf and
// groupByDay (./media). `takenAt` is left alone: books are matched to renamed files by it, so it only ever says what
// the file itself says.
import { isRealDay } from './dates'
import { localTimes } from './google/localTime'
import { dayOf, type MediaItem } from './media'
import type { Book } from './model'
import type { Op } from './ops'

export interface NameDate {
  day: string // YYYY-MM-DD
  /** Local time of day, HH:mm:ss, when the name has one that is the photo's own. */
  time?: string
  /** A camera gave the name on taking the photo, so its day counts wherever it falls. */
  sure: boolean
}

export const MIN_NAME_DAY = '1990-01-01'
const p2 = (n: number) => String(n).padStart(2, '0')
/** The day after today by this computer's clock: a photo may come from a place where it is tomorrow already. */
export function tomorrow(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}

// No lookbehind anywhere here: older Safaris refuse the whole script over one.
const DATE = /(\d{4})([-._]?)(\d{2})\2(\d{2})/g
/** Right after a date: a time with or without separators, thousandths, AM or PM. */
const TIME = /^(?:[-_T ]|\s\p{L}{1,3}\s)?(?:(\d{2})(\d{2})(\d{2})|(\d{1,2})([-._:])(\d{2})\5(\d{2}))(?:[-_.]?\d{3})?(?!\d)(?:\s?([AP])M\b)?/iu
/** What may stand right before a date that is written without separators. */
const GLUED = /(?:^|[^A-Za-z])(?:IMG|MVIMG|DSC|P|Screenshot)$/i
/**
 * A whole name as a camera gives it: a known beginning (1), a date and a time, and what cameras add (4), such as a
 * counter or HDR. Without the beginning it is a camera's only when nothing is added. Every other name with a date may have
 * been given long after: on scanning, sending, saving or editing the photo, or on taking a picture of the screen.
 */
const CAMERA = /^((?:IMG|MVIMG|DSC|P|WP|C360)[-_]?)?\d{4}([-._]?)\d{2}\2\d{2}[-_T ]?\d{2}([-._:]?)\d{2}\3\d{2}(?:[-_.]?\d{3})?((?:[-_ ~](?:\d{1,3}|HDR|BURST\d*|COVER|PORTRAIT|NIGHT|PANO|PRO)|[-_ ~]?\(\d{1,3}\))*)$/i
const SCREENSHOT = /screen ?shot/i

function timeAfter(rest: string): { time?: string; length: number } | null {
  const m = TIME.exec(rest)
  if (!m) return null
  let h = Number(m[1] ?? m[4])
  const half = m[8]?.toUpperCase()
  if (half && (h < 1 || h > 12)) return { length: m[0].length }
  if (half) h = (h % 12) + (half === 'P' ? 12 : 0)
  const mi = m[2] ?? m[6], s = m[3] ?? m[7]
  return h < 24 && Number(mi) < 60 && Number(s) < 60 ? { time: `${p2(h)}:${mi}:${s}`, length: m[0].length } : { length: m[0].length }
}

/**
 * The date a file name holds, or null. It must be a real day from 1990 to tomorrow and stand by itself, not inside a
 * longer number or word; a name with two different days says nothing.
 */
export function dateFromName(relPath: string, last = tomorrow()): NameDate | null {
  const name = plainName(relPath), found = readName(name, last)
  if (!found) return null
  const { day, time } = found, camera = CAMERA.exec(name)
  // The time of any other name is when it was sent or saved, or (Pixel's PXL_) the time in London.
  const known = time !== undefined && (camera !== null || SCREENSHOT.test(name))
  return { day, ...(known ? { time } : {}), sure: known && camera !== null && (!!camera[1] || !camera[4]) }
}

/** The day and clock time a name holds, whoever gave it, for telling a time zone by; not Pixel's, which are in world time. */
function clockInName(relPath: string, last: string): { day: string; time: string } | null {
  const name = plainName(relPath), found = /^PXL_/i.test(name) ? null : readName(name, last)
  return found?.time === undefined ? null : { day: found.day, time: found.time }
}

const plainName = (relPath: string) => relPath.slice(relPath.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '').slice(0, 300)

function readName(name: string, last: string): { day: string; time?: string } | null {
  let day: string | null = null, time: string | undefined
  for (const m of name.matchAll(DATE)) {
    const before = name.slice(0, m.index), rest = name.slice(m.index + m[0].length)
    if (/\d$/.test(before) || /\d[-.]$/.test(before) || (m[2] === '_' && /\d_$/.test(before)) || (/[A-Za-z]$/.test(before) && !(m[2] === '' && GLUED.test(before)))) continue
    const at = timeAfter(rest)
    // Digits right after the date are its time or part of another number.
    if (/^\d{15,}$/.test(m[0] + (/^\d*/.exec(rest)?.[0] ?? '')) && !CAMERA.test(name)) continue // an id, not a date with thousandths
    if (/^\d/.test(rest) ? !at?.time : !at && /^[A-Za-z]/.test(rest)) continue
    const iso = `${m[1]}-${m[3]}-${m[4]}`
    if (!isRealDay(iso) || iso < MIN_NAME_DAY || iso > last) continue
    if (day !== null && day !== iso) return null
    day = iso
    time ??= at?.time
  }
  return day === null ? null : { day, ...(time !== undefined ? { time } : {}) }
}

type Guess = NameDate & { from: 'name' | 'google' }
/**
 * What stands in for the date of each photo without its own. A camera's own name goes first, being the clock where it was
 * taken; then Google's date, unless that may only be the upload's and the name holds one.
 */
function guesses(items: MediaItem[], offsets: Record<string, number>, last: string): (Guess | null)[] {
  let local: ReturnType<typeof localTimes> | null = null
  return items.map((i) => {
    if (i.takenAt) return null
    const n = dateFromName(i.relPath, last), { google } = i
    if (google && !n?.sure && !(google.uploaded && n)) {
      local ??= localTimes(items, offsets, (p) => clockInName(p, last))
      const at = local({ ...i, google })
      if (at.day <= last) return { ...at, sure: !google.uploaded, from: 'google' }
    }
    return n && { ...n, from: 'name' }
  })
}

/** An item as it was scanned, without the days of an earlier datedItems. */
function bare(i: MediaItem): MediaItem {
  if (!i.dated && !i.nameDay) return i
  const { dated, nameDay: _n, nameCounts: _c, dayFrom: _f, utc, ...rest } = i
  void _n; void _c; void _f
  return utc === undefined || dated?.from === 'google' ? rest : { ...rest, utc }
}

/**
 * The scanned photos with the days that stand in where their own data has none. A day set by hand wins. A date in a
 * camera's own name counts by itself, and so does Google's, unless that may only be the upload's. Any other is a guess, which counts from the first to the last day the
 * photos' own data and camera names cover, when there are no such days, or for a photo that is picked (so that a camera
 * photo added to a book of chat photos doesn't take their days away). Those photos are the person's own (`from`), and for
 * a friend's the owner's too: nobody's days are moved by what somebody else's camera says. Otherwise it is only offered (`nameDay`). The same
 * list when there is nothing to add.
 */
export function datedItems(items: MediaItem[], book: Pick<Book, 'photos' | 'picks' | 'cameraOffsetsMin'>, last = tomorrow()): MediaItem[] {
  if (items.every((i) => i.takenAt)) return items
  const byHand = new Map(book.photos.flatMap((p) => (p.setDay === undefined ? [] : [[p.id, p.setDay] as const])))
  const picked = new Set(book.picks), offsets = book.cameraOffsetsMin
  const names = guesses(items, offsets, last)
  const named = (i: MediaItem, n: Guess): MediaItem => ({ ...i, dated: { day: n.day, ...(n.time ? { time: n.time } : {}), from: n.from }, ...(n.from === 'google' && i.google ? { utc: i.google.utc } : {}) })
  const spans = new Map<string, [string, string]>()
  items.forEach((i, k) => {
    const n = names[k]
    const day = i.takenAt ? dayOf(i, offsets) : n?.sure ? dayOf(named(i, n), offsets) : null
    if (day === null) return
    const whose = i.from ?? '', s = spans.get(whose)
    if (!s) spans.set(whose, [day, day])
    else if (day < s[0]) s[0] = day
    else if (day > s[1]) s[1] = day
  })
  const inTrip = (day: string, from = '') => {
    const known = [...new Set([from, ''])].flatMap((w) => { const s = spans.get(w); return s ? [s] : [] })
    return !known.length || known.some(([first, end]) => day >= first && day <= end)
  }
  let changed = false
  const out = items.map((given, k) => {
    if (given.takenAt) return given
    const i = bare(given), n = names[k], hand = byHand.get(i.id)
    if (!n && !hand) return i
    changed = true
    const counts = !!n && (n.sure || inTrip(n.day, i.from))
    const offered: Partial<MediaItem> = n ? { nameDay: n.day, ...(n.from === 'google' ? { dayFrom: 'google' as const } : {}), ...(counts ? { nameCounts: true } : {}) } : {}
    if (hand !== undefined) return { ...i, ...offered, ...(hand ? { dated: { day: hand, from: 'hand' as const } } : {}) }
    return { ...(n && (counts || picked.has(i.id)) ? named(i, n) : i), ...offered }
  })
  return changed ? out : items
}

/**
 * Puts photos on a day and picks them, or with null takes their date away and the pick with it; undefined goes back to
 * the date in the file name or from Google Photos (`offered`: the photos that have one from there). All in one edit. A photo that is picked or unpicked by this is new to go through. That a date was taken away is noted only where it would come back.
 */
export const setPhotoDays = (days: ReadonlyMap<string, string | null | undefined>, offered?: ReadonlySet<string>): Op => (b: Book) => {
  const add = new Set<string>(), drop = new Set<string>()
  let changed = false
  const picked = new Set(b.picks)
  const photos = b.photos.map((given) => {
    if (!days.has(given.id)) return given
    let p = given
    if (p.decided && picked.has(p.id) === (days.get(p.id) === null)) {
      const { decided: _was, ...rest } = p
      void _was
      p = rest
      changed = true
    }
    let day = days.get(p.id)
    if (day === null) { drop.add(p.id); if (!dateFromName(p.relPath) && !offered?.has(p.id)) day = undefined } else add.add(p.id)
    if (p.setDay === day) return p
    changed = true
    const { setDay: _old, ...rest } = p
    void _old
    return day === undefined ? rest : { ...rest, setDay: day }
  })
  for (const id of b.picks) add.delete(id)
  const picks = add.size || b.picks.some((id) => drop.has(id)) ? [...b.picks.filter((id) => !drop.has(id)), ...add] : b.picks
  return changed || picks !== b.picks ? { ...b, ...(changed ? { photos } : {}), picks } : b
}
