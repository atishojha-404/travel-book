// What is said about a friend's photos: what their folder has for the trip, and what came of copying them.
import { shortDate } from '../core/dates'
import { count } from '../core/progress'
import { leftOf, names, toldWords, type CopyResult } from '../platform/copyPhotos'
import type { CopiedIn, Days, Found, FriendPhoto, Group } from '../platform/friendFolder'
import { sizeText } from './sizeText'

const NAMED = 5
const listed = (all: readonly string[]): string => all.slice(0, NAMED).join(', ') + (all.length > NAMED ? ` and ${count(all.length - NAMED)} more` : '')
export const photosOf = (n: number): string => `${count(n)} ${n === 1 ? 'photo' : 'photos'}`
const are = (n: number): string => `${count(n)} ${n === 1 ? 'is' : 'are'}`
const theyAre = (n: number): string => `${count(n)} ${n === 1 ? 'was' : 'were'}`
/** "3 Mar 2021 to 9 Nov 2024", or the one day. */
const fromTo = ([a, b]: Days): string => (a === b ? shortDate(a) : `${shortDate(a)} to ${shortDate(b)}`)
/** The same as short as it can be said: "4 to 9 Nov". */
function shortly([a, b]: Days): string {
  const [ya, ma] = a.split('-'), [yb, mb] = b.split('-'), end = shortDate(b).replace(/ \d{4}$/, '')
  if (a === b) return end
  if (ya !== yb) return fromTo([a, b])
  return `${ma === mb ? Number(a.slice(8)) : shortDate(a).replace(/ \d{4}$/, '')} to ${end}`
}
const both = (...groups: Group[]): Group => ({ photos: groups.flatMap((g) => g.photos), bytes: groups.reduce((n, g) => n + g.bytes, 0) })

export interface Offer {
  /** Those of the trip's days, or when there are none those without a date, with a word for the button; null when that is nothing or all. */
  main: { files: FriendPhoto[]; label: string } | null
  all: { files: FriendPhoto[]; label: string } | null
  /** Whether it is asked if those without a date come too. */
  undated: number
  /** How large it is what the first of the buttons copies: with days that may be wrong that is all. */
  size: string
}

/** What can be copied of what was found. `undated`: those without a date too. */
export function offerOf(f: Found, undated: boolean): Offer {
  const every = both(f.near, f.undated, f.far), n = every.photos.length
  // Without days of the trip to go by, or any photo from them, there is nothing to choose.
  const asks = !!f.tripDays && f.near.photos.length > 0 && f.undated.photos.length > 0 && f.undated.photos.length < n
  const first = !f.tripDays || !f.near.photos.length ? null : undated && asks ? both(f.near, f.undated) : f.near
  // With none from those days, perhaps as they are in the trip already, those without a date may be all that is still missing.
  const only = f.tripDays && !f.near.photos.length ? f.undated : null, some = first ?? only, one = some?.photos.length === 1
  const main = some && some.photos.length > 0 && some.photos.length < n ? { files: some.photos, label: `Copy the ${one ? 'photo' : count(some.photos.length)}${only ? ' without a date' : ''}` } : null
  const all = n ? { files: every.photos, label: n === 1 ? 'Copy the photo' : main ? `Copy all ${count(n)} (${sizeText(every.bytes)})` : `Copy ${f.near.photos.length === n && f.tripDays ? 'the' : 'all'} ${count(n)}` } : null
  return { main, all, undated: asks ? f.undated.photos.length : 0, size: sizeText((main && some && !wrongDays(f) ? some : every).bytes) }
}

/** What is in the folder, as a few sentences. */
export function foundWords(name: string, f: Found): string {
  const { near, undated, far, same, friendDays, tripDays } = f, rest = near.photos.length + undated.photos.length + far.photos.length
  const others = same > 0 ? 'of the others ' : ''
  return [
    `${name}'s folder has ${photosOf(f.photos)}${friendDays ? `, from ${fromTo(friendDays)}` : ', none with a date'}.`,
    same > 0 && `${are(same)} in your trip already.`,
    rest > 0 && friendDays && (!tripDays ? 'No photo of your trip has a date, so all are offered.'
      : near.photos.length ? `${are(near.photos.length)} from the days of your trip (${shortly(tripDays)}, and a day before and after).`
        : far.photos.length > 0 && `None ${others}are from the days of your trip, ${fromTo(tripDays)}.`),
    friendDays && undated.photos.length > 0 && `${count(undated.photos.length)} ${undated.photos.length === 1 ? 'has' : 'have'} no date.`,
  ].filter(Boolean).join(' ')
}
/** None is from the trip's days, not even of those that are in the trip already, and some are from others: perhaps for a wrong clock. */
export const wrongDays = (f: Found): boolean => !!f.tripDays && !f.near.photos.length && !f.sameNear && f.far.photos.length > 0

/** What stays behind. */
export function leftWords(f: Found): string {
  const bad = f.failures.map((x) => x.id)
  return [
    bad.length > 0 && `${count(bad.length)} can't be read and ${bad.length === 1 ? 'is' : 'are'} left out: ${listed(bad)}.`,
    f.videos > 0 && `${count(f.videos)} ${f.videos === 1 ? 'video is' : 'videos are'} left out.`,
    f.zips > 0 && `It also has ${f.zips === 1 ? 'a zip file' : `${count(f.zips)} zip files`}: photos in ${f.zips === 1 ? 'it' : 'them'} are seen once ${f.zips === 1 ? 'it is' : 'they are'} unpacked.`,
  ].filter(Boolean).join(' ')
}

/** The end of the reason of a photo that was copied, but could not be looked at after that. */
const UNCHECKED = 'could not be checked after copying'

/**
 * What came of copying. `fresh`: how many new photos were then found in the trip, or null when that could not be looked
 * at; `same`: how many were known to be there before.
 */
export function copiedWords(name: string, r: CopiedIn, { fresh, same = 0 }: { fresh: number | null; same?: number }): { text: string; came: number } {
  const came = Math.max(r.added.length, fresh ?? 0)
  let kept = came - r.added.length // so many of those that could not be checked are there after all
  const failed = r.failed.filter((f) => !(kept > 0 && f.why.includes(UNCHECKED) && kept--)), there = r.same + same
  const again = r.cancelled || r.full || failed.length > 0
  const text = [
    came ? `${photosOf(came)} from ${name}${r.cancelled ? ' before you stopped' : ''}.` : `No photos of ${name} were added${r.cancelled ? ' before you stopped' : ''}.`,
    there > 0 && `${theyAre(there)} there already.`,
    r.full && 'Then there was no more room on the disk.',
    failed.length > 0 && `${count(failed.length)} could not be copied: ${listed(failed.map((f) => `${f.name} (${f.why})`))}.`,
    again && `To copy the rest, ${r.full ? 'make room and ' : ''}add the same folder again.`,
    came > 0 && fresh === null && 'Open the trip again to see them.',
    came > 0 && fresh !== null && (came === 1 ? 'It is not picked yet.' : 'None are picked yet.'),
  ].filter(Boolean).join(' ')
  return { text, came }
}

export function isUnchecked(r: CopiedIn): boolean { return r.failed.some((f) => f.why.includes(UNCHECKED)) }

/** The same for a trip kept in the browser. `again`: what to choose to get the rest; `same`: how many were known to be there before. */
export function keptWords(name: string, r: CopyResult, { again, same = 0 }: { again: 'folder' | 'photos'; same?: number }): { text: string; came: number } {
  const came = r.added.length, there = r.same + same, full = r.full.length
  const text = [
    came ? `${photosOf(came)} from ${name}${r.cancelled ? ' before you stopped' : ''}.` : `No photos of ${name} were added${r.cancelled ? ' before you stopped' : ''}.`,
    there > 0 && `${theyAre(there)} there already.`,
    toldWords(r),
    leftOf(r),
    r.failed.length > 0 && `${count(r.failed.length)} could not be read: ${listed(r.failed.map((f) => `${f.name} (${f.why})`))}.`,
    full > 0 && `There was no room for ${came ? `${count(full)} more` : photosOf(full)}: ${names(r.full)}.`,
    (r.cancelled || full > 0) && `To add the rest, ${full ? 'make room and ' : ''}choose the same ${again} again.`,
    came > 0 && (came === 1 ? 'It is not picked yet.' : 'None are picked yet.'),
  ].filter(Boolean).join(' ')
  return { text, came }
}
