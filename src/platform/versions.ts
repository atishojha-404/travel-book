// Earlier versions of a book, kept in the browser (IndexedDB via idb-keyval, one database like the other stores).
// The pure parts (planAdd, versionsFor, texts) are tested directly; the wrapper only reads, writes and deletes.
// Records are keyed `<folder name>\u0000<id>`, so a folder name's versions are found from the keys alone. The total
// across trips is counted from a small index in its own database, so other trips' books are read only once, to index
// them. The index can always be made again from the versions; the versions are what matters.
import { createStore, del, delMany, entries, get, getMany, keys, set, type UseStore } from 'idb-keyval'
import type { Book } from '../core/model'
import { sameBook, sharesPhotos } from '../core/serialize'

export type VersionReason =
  | 'auto' | 'before-build' | 'before-page-size' | 'before-style' | 'before-notes' | 'before-fresh' | 'before-restore' | 'before-look' | 'named'

export interface Version {
  id: string; folderName: string; folderKey: string; savedAt: string; reason: VersionReason; label?: string; pages: number; book: Book
}
export interface NewVersion { folderKey: string; reason: VersionReason; label?: string; book: Book }

/** `unnamed` and `named` are per trip; `total` is the unnamed ones of all trips, less the newest `floor` of each folder key. */
export const VERSION_LIMITS = { unnamed: 30, named: 20, nameMax: 60, total: 200, floor: 5 }
export const NAMED_FULL = 'You have 20 named versions; delete one to save another.'

let store: UseStore | null = null
const versionStore = () => (store ??= createStore('travel-book-versions', 'versions'))
// A database of its own: idb-keyval creates a single object store per database.
let index: UseStore | null = null
const indexStore = () => (index ??= createStore('travel-book-versions-index', 'versions'))

/** Folder keys are `<name>|<count>|<bytes>`; the name may itself contain `|`. */
export const folderNameOf = (folderKey: string): string => {
  const parts = folderKey.split('|')
  return parts.length > 2 ? parts.slice(0, -2).join('|') : folderKey
}

const time = (iso: string): number => { const t = Date.parse(iso); return Number.isNaN(t) ? -Infinity : t }
const byAge = (a: { savedAt: string }, b: { savedAt: string }): number => {
  const x = time(a.savedAt), y = time(b.savedAt)
  return x === y ? 0 : x - y
}

interface Trip { folderKey: string; photos: Book['photos'] }
const tripOf = (v: Pick<Version, 'folderKey' | 'book'>): Trip => ({ folderKey: v.folderKey, photos: v.book.photos })
/**
 * Whether two books of the same folder name are of the same trip: the same folder key, or shared photos, asked both
 * ways so that a book with a few photos and a later one with many still match. A book without photos matches by
 * its folder key only.
 */
export const sameTrip = (a: Trip, b: Trip): boolean =>
  a.folderKey === b.folderKey || sharesPhotos(a, b.photos) || sharesPhotos(b, a.photos)

/** The versions of the same trip as `v`. */
const ofTrip = (all: Version[], v: Pick<Version, 'folderKey' | 'book'>): Version[] => {
  const folderName = folderNameOf(v.folderKey), trip = tripOf(v)
  return all.filter((e) => e.folderName === folderName && sameTrip(tripOf(e), trip))
}

/**
 * What adding a version does: the record to store (or none), the ids to drop, a refusal, or — when a before-*
 * version is skipped because the newest is an auto version of the identical book — that record's new reason.
 */
export interface AddPlan { add: Version | null; drop: string[]; refused?: string; relabel?: { id: string; reason: VersionReason } }

export function planAdd(existing: Version[], v: NewVersion, now: Date, newId: string): AddPlan {
  const folderName = folderNameOf(v.folderKey)
  const mine = ofTrip(existing, v)
  const label = v.label?.trim().slice(0, VERSION_LIMITS.nameMax)
  const named = v.reason === 'named'
  if (named && mine.filter((e) => e.reason === 'named').length >= VERSION_LIMITS.named) return { add: null, drop: [], refused: NAMED_FULL }
  if (!named && mine.length) {
    const newest = mine.reduce((a, b) => (time(b.savedAt) > time(a.savedAt) ? b : a))
    if (sameBook(newest.book, v.book)) {
      const relabel = v.reason.startsWith('before-') && newest.reason === 'auto'
      return { add: null, drop: [], ...(relabel ? { relabel: { id: newest.id, reason: v.reason } } : {}) }
    }
  }
  const add: Version = {
    id: newId, folderName, folderKey: v.folderKey, savedAt: now.toISOString(), reason: v.reason,
    ...(label ? { label } : {}), pages: v.book.pages.length, book: v.book,
  }
  let drop: string[] = []
  if (!named) {
    const unnamed = mine.filter((e) => e.reason !== 'named').sort(byAge)
    const over = unnamed.length + 1 - VERSION_LIMITS.unnamed
    if (over > 0) drop = unnamed.slice(0, over).map((e) => e.id)
  }
  return { add, drop }
}

/** What the index holds under a version's key. None of it ever changes, so an entry is missing or right, never outdated. */
interface IndexEntry { savedAt: string; folderKey: string; named: boolean }
export interface IndexRow extends IndexEntry { key: string }

/**
 * The versions to drop, oldest first, to get back to VERSION_LIMITS.total unnamed ones across all trips. Named
 * versions, the one just added and the newest few unnamed of each folder key always stay.
 */
export function planCap(index: IndexRow[], justAdded: string): string[] {
  const unnamed = index.filter((r) => !r.named).sort(byAge)
  const over = unnamed.length - VERSION_LIMITS.total
  if (over <= 0) return []
  const kept = new Map<string, number>()
  const free: string[] = []
  for (const r of [...unnamed].reverse()) {
    const n = kept.get(r.folderKey) ?? 0
    kept.set(r.folderKey, n + 1)
    if (n >= VERSION_LIMITS.floor && r.key !== justAdded) free.push(r.key)
  }
  return free.reverse().slice(0, over)
}

/** Whether a stored version is about the open book; gets the version too (a book with no photos matches by folder key). */
export type Belongs = (b: Book, v: Version) => boolean

/** Newest first: same folder name, and the book `belongs` (its photos still match this folder). */
export const versionsFor = (all: Version[], folderName: string, belongs: Belongs): Version[] =>
  all.filter((v) => v.folderName === folderName && belongs(v.book, v)).sort((a, b) => time(b.savedAt) - time(a.savedAt))

const REASONS: Record<Exclude<VersionReason, 'named'>, string> = {
  auto: 'Every 10 minutes',
  'before-build': 'Before rebuilding the layout',
  'before-page-size': 'Before changing the page size',
  'before-style': 'Before changing the style',
  'before-notes': "Before bringing in friends' notes",
  'before-fresh': 'Before starting fresh',
  'before-restore': 'Before restoring a version',
  'before-look': 'Before using a saved look',
}
export const reasonText = (v: Pick<Version, 'reason' | 'label'>): string => (v.reason === 'named' ? (v.label ?? '') : REASONS[v.reason])

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function versionTime(iso: string): string {
  const d = new Date(iso)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${two(d.getHours())}:${two(d.getMinutes())}`
}
export const pagesText = (n: number): string => `${n} ${n === 1 ? 'page' : 'pages'}`

// ---- storage ---------------------------------------------------------------------------------------

/** The store key of a version: its folder name, a NUL (never in a folder name), then its id. */
export const versionKey = (folderName: string, id: string): string => `${folderName}\u0000${id}`
/** Whether a store key belongs to this folder name (and not to one that merely starts the same). */
export const isVersionKeyOf = (key: IDBValidKey, folderName: string): key is string =>
  typeof key === 'string' && key.startsWith(`${folderName}\u0000`)

/** This folder name's versions: the keys first, then only those values. */
async function readFolder(folderName: string): Promise<Version[]> {
  const mine = (await keys(versionStore())).filter((k) => isVersionKeyOf(k, folderName))
  if (!mine.length) return []
  const vs = await getMany<Version | undefined>(mine, versionStore())
  return vs.flatMap((v) => (v?.book && v.folderName === folderName ? [v] : []))
}

const isQuota = (e: unknown): boolean => e instanceof DOMException && e.name === 'QuotaExceededError'

const entryOf = (v: Version): IndexEntry => ({ savedAt: v.savedAt, folderKey: v.folderKey, named: v.reason === 'named' })
const isEntry = (e: unknown): e is IndexEntry => {
  const x = e as IndexEntry | undefined
  return typeof x?.savedAt === 'string' && typeof x.folderKey === 'string' && typeof x.named === 'boolean'
}

/** Index entries go after their versions. One left behind is removed at the next add. */
async function dropEntries(ks: string[]): Promise<void> {
  try { await delMany(ks, indexStore()) } catch { /* healed at the next add */ }
}

/**
 * Every version's details, from the index. A version missing from it is read (one book in memory at a time) and
 * added; an entry without a version is removed. With `needIndex` a failing index throws, so that not every book is
 * read again at each add; without it the versions themselves are read instead.
 */
async function readIndex(needIndex: boolean): Promise<IndexRow[]> {
  const tolerate = (e: unknown) => { if (needIndex) throw e }
  // The index before the keys: a version is stored before its entry, so an entry read here whose key is then not
  // there belongs to a deleted version, not to one another tab is just adding.
  const known = new Map<IDBValidKey, unknown>(await entries<IDBValidKey, unknown>(indexStore()).catch((e) => { tolerate(e); return [] }))
  const stored = await keys(versionStore())
  const rows: IndexRow[] = []
  for (const key of stored) {
    if (typeof key !== 'string') continue
    let entry = known.get(key)
    known.delete(key)
    if (!isEntry(entry)) {
      // A record that cannot be read is left alone, and does not stop the others being counted.
      const v = await get<Version>(key, versionStore()).catch(() => undefined)
      entry = v && entryOf(v)
      if (!isEntry(entry)) continue
      await set(key, entry, indexStore()).catch(tolerate)
    }
    rows.push({ key, ...(entry as IndexEntry) })
  }
  if (known.size) await delMany([...known.keys()], indexStore()).catch(tolerate)
  return rows
}

/** Indexes the version just stored and drops the oldest ones of any trip past the total. */
async function capTotal(key: string, added: Version): Promise<void> {
  await set(key, entryOf(added), indexStore())
  const rows = await readIndex(true)
  if (!planCap(rows, key).length) return
  // Indexing can take a while: versions deleted meanwhile (another tab) no longer count.
  const live = new Set(await keys(versionStore()))
  const doomed = planCap(rows.filter((r) => live.has(r.key)), key)
  if (!doomed.length) return
  await delMany(doomed, versionStore())
  await dropEntries(doomed)
}

/** How many versions may go to make room for one when storage is full. */
const MAKE_ROOM_MAX = 5

/**
 * Stores a version when storage is full: this trip's oldest unnamed version goes first (`own`, oldest first: those
 * over the trip's limit, else the one oldest), then the oldest of any trip, one at a time until it fits. If it never
 * fits, what was dropped is put back, so a disk filled by something else does not eat up the versions.
 */
async function makeRoomAndStore(key: string, add: Version, own: string[], full: unknown): Promise<void> {
  const dropped: [string, Version][] = []
  const waiting = [...own]
  let others = false
  let error = full
  while (dropped.length < MAKE_ROOM_MAX) {
    if (!waiting.length && !others) {
      others = true
      const rows = await readIndex(false).catch(() => [])
      waiting.push(...rows.filter((r) => !r.named).sort(byAge).map((r) => r.key))
    }
    const k = waiting.shift()
    if (k === undefined) break
    // Gone meanwhile (another tab), or unreadable and so impossible to put back: leave it.
    const old = await get<Version>(k, versionStore()).catch(() => undefined)
    if (!old) continue
    try {
      await del(k, versionStore())
      dropped.push([k, old])
      await set(key, add, versionStore())
    } catch (e) {
      error = e
      if (isQuota(e)) continue
      break
    }
    await dropEntries(dropped.map(([d]) => d))
    return
  }
  // The newest first, should they not all fit.
  for (const [k, old] of dropped.sort((a, b) => byAge(b[1], a[1]))) await set(k, old, versionStore()).catch(() => {})
  throw error
}

export async function addVersion(v: NewVersion): Promise<{ stored: boolean; refused?: string }> {
  try {
    const folderName = folderNameOf(v.folderKey)
    const all = await readFolder(folderName)
    const plan = planAdd(all, v, new Date(), crypto.randomUUID())
    const keyOf = (id: string) => versionKey(folderName, id)
    if (plan.refused) return { stored: false, refused: plan.refused }
    if (plan.relabel) {
      const { id, reason } = plan.relabel
      const old = all.find((x) => x.id === id)
      if (old) await set(keyOf(id), { ...old, reason }, versionStore())
    }
    if (!plan.add) return { stored: false }
    const key = keyOf(plan.add.id)
    const over = plan.drop.map(keyOf)
    try {
      await set(key, plan.add, versionStore())
    } catch (e) {
      if (!isQuota(e)) throw e
      const oldest = ofTrip(all, v).filter((x) => x.reason !== 'named').sort(byAge).slice(0, 1).map((x) => keyOf(x.id))
      await makeRoomAndStore(key, plan.add, over.length ? over : oldest, e)
    }
    // The version is kept from here on: tidying up may fail, and is done again at the next add.
    try {
      if (over.length) {
        await delMany(over, versionStore())
        await dropEntries(over)
      }
      await capTotal(key, plan.add)
    } catch (e) {
      console.warn('Could not tidy up the earlier versions', e)
    }
    return { stored: true }
  } catch {
    return { stored: false }
  }
}

export async function listVersions(folderName: string, belongs: Belongs): Promise<Version[]> {
  return versionsFor(await readFolder(folderName), folderName, belongs)
}

export async function deleteVersion(v: Pick<Version, 'folderName' | 'id'>): Promise<void> {
  const key = versionKey(v.folderName, v.id)
  await del(key, versionStore())
  await dropEntries([key])
}

export async function deleteAllVersions(folderName: string, belongs: Belongs): Promise<void> {
  const ks = (await listVersions(folderName, belongs)).map((v) => versionKey(v.folderName, v.id))
  await delMany(ks, versionStore())
  await dropEntries(ks)
}
