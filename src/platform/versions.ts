// Earlier versions of a book, kept in the browser (IndexedDB via idb-keyval, one database like the other stores).
// The pure parts (planAdd, versionsFor, texts) are tested directly; the wrapper only reads, writes and deletes.
// Records are keyed `<folder name>\u0000<id>`, so a folder name's versions are found from the keys alone. The total
// across trips is counted from a small index in its own database, so other trips' books are read only once, to index
// them. The index can always be made again from the versions; the versions are what matters.
import { createStore, del, delMany, entries, get, keys, set, type UseStore } from 'idb-keyval'
import type { Book } from '../core/model'
import { photosAllIn, sameBook, sharesPhotos } from '../core/serialize'

export type VersionReason =
  | 'auto' | 'before-build' | 'before-page-size' | 'before-style' | 'before-notes' | 'before-fresh' | 'before-restore' | 'before-look' | 'named'

export interface Version {
  id: string; folderName: string; folderKey: string; savedAt: string; reason: VersionReason; label?: string; pages: number; book: Book
  /** Set when the clock was behind the trip's newest version: the time to order by, just after that one. */
  orderAt?: string
}
export interface NewVersion { folderKey: string; reason: VersionReason; label?: string; book: Book }

/**
 * `unnamed` and `named` are per trip. `total` is how many unnamed versions all trips may have together; past it the
 * oldest go, but the newest `floor` of each folder key stay even then.
 */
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
type Aged = Pick<Version, 'savedAt' | 'orderAt'>
const ageOf = (v: Aged): number => time(v.orderAt ?? v.savedAt)
const byAge = (a: Aged, b: Aged): number => {
  const x = ageOf(a), y = ageOf(b)
  return x === y ? 0 : x - y
}
const newestOf = <T extends Aged>(vs: T[]): T | undefined => (vs.length ? vs.reduce((a, b) => (ageOf(b) > ageOf(a) ? b : a)) : undefined)

export interface Trip { folderKey: string; photos: Book['photos'] }
/** What the limits need of a stored version; the book itself may be left out, all but its photos. */
export type StoredVersion = Omit<Version, 'book'> & { book: Book | Pick<Book, 'photos'> }
const tripOf = (v: Pick<StoredVersion, 'folderKey' | 'book'>): Trip => ({ folderKey: v.folderKey, photos: v.book.photos })
/**
 * Whether a stored version, of the same folder name, is of the open book's trip: the same folder key, or its photos
 * are shared with the open book (sharesPhotos). A book that lost most of its photos since still matches when all of
 * those left, or enough of them, are in the version; half would let a book of two photos claim another trip that
 * has one of them. A book without photos matches by its folder key only.
 */
export const sameTrip = (stored: Trip, open: Trip): boolean =>
  stored.folderKey === open.folderKey || sharesPhotos(stored, open.photos) || photosAllIn(open, stored.photos)

/**
 * What adding a version does: the record to store (or none), the ids to drop, the trip's `own` unnamed ones
 * oldest first (what may go when storage is full), a refusal, or — when a before-*
 * version is skipped because the newest is an auto version of the identical book — that record's new reason.
 */
export interface AddPlan { add: Version | null; drop: string[]; own?: string[]; refused?: string; relabel?: { id: string; reason: VersionReason } }

export function planAdd(existing: StoredVersion[], v: NewVersion, now: Date, newId: string): AddPlan {
  const folderName = folderNameOf(v.folderKey)
  const mine = existing.filter((e) => e.folderName === folderName && sameTrip(tripOf(e), tripOf(v)))
  const newest = newestOf(mine)
  const label = v.label?.trim().slice(0, VERSION_LIMITS.nameMax)
  const named = v.reason === 'named'
  if (named && mine.filter((e) => e.reason === 'named').length >= VERSION_LIMITS.named) return { add: null, drop: [], refused: NAMED_FULL }
  if (!named && newest && 'pages' in newest.book && sameBook(newest.book, v.book)) {
    const relabel = v.reason.startsWith('before-') && newest.reason === 'auto'
    return { add: null, drop: [], ...(relabel ? { relabel: { id: newest.id, reason: v.reason } } : {}) }
  }
  const after = newest ? ageOf(newest) : -Infinity
  const add: Version = {
    id: newId, folderName, folderKey: v.folderKey, savedAt: now.toISOString(), reason: v.reason,
    ...(label ? { label } : {}), pages: v.book.pages.length, book: v.book,
    ...(after >= now.getTime() ? { orderAt: new Date(after + 1).toISOString() } : {}),
  }
  const unnamed = mine.filter((e) => e.reason !== 'named').sort(byAge).map((e) => e.id)
  const over = named ? 0 : Math.max(0, unnamed.length + 1 - VERSION_LIMITS.unnamed)
  return { add, drop: unnamed.slice(0, over), own: unnamed }
}

/** What the index holds under a version's key. None of it ever changes, so an entry is missing or right, never outdated. */
interface IndexEntry { /** The version's orderAt, if it has one. */ savedAt: string; folderKey: string; named: boolean }
export interface IndexRow extends IndexEntry { key: string }

/** The unnamed versions that may go for another trip's sake, oldest first: all but the newest few of each folder key. */
function droppable(index: IndexRow[]): string[] {
  const kept = new Map<string, number>()
  const free: string[] = []
  for (const r of index.filter((x) => !x.named).sort(byAge).reverse()) {
    const n = kept.get(r.folderKey) ?? 0
    kept.set(r.folderKey, n + 1)
    if (n >= VERSION_LIMITS.floor) free.push(r.key)
  }
  return free.reverse()
}

/**
 * The versions to drop, oldest first, to get back to VERSION_LIMITS.total unnamed ones across all trips. Named
 * versions, the one just added and the newest few unnamed of each folder key always stay.
 */
export function planCap(index: IndexRow[], justAdded: string): string[] {
  const over = index.filter((r) => !r.named).length - VERSION_LIMITS.total
  return over > 0 ? droppable(index).filter((k) => k !== justAdded).slice(0, over) : []
}

/** Whether a stored version is about the open book; gets the version too (a book with no photos matches by folder key). */
export type Belongs = (b: Book, v: Version) => boolean

/** Newest first: same folder name, and the book `belongs` (its photos still match this folder). */
export const versionsFor = (all: Version[], folderName: string, belongs: Belongs): Version[] =>
  all.filter((v) => v.folderName === folderName && belongs(v.book, v)).sort((a, b) => byAge(b, a))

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

/** Hands over this folder name's versions one at a time, so that not all their books are in memory at once. */
async function eachVersion(folderName: string, take: (v: Version) => void): Promise<void> {
  for (const k of await keys(versionStore())) {
    if (!isVersionKeyOf(k, folderName)) continue
    // One that cannot be read does not hide the others.
    const v = await get<Version>(k, versionStore()).catch(() => undefined)
    if (v?.book && v.folderName === folderName) take(v)
  }
}

/** What planAdd needs of this folder name's versions: only the newest of the trip keeps its book, to compare with. */
async function readForLimits(folderName: string, trip: Trip): Promise<StoredVersion[]> {
  const all: StoredVersion[] = []
  let newest = -1
  const slim = (v: StoredVersion): StoredVersion => ({ ...v, book: { photos: v.book.photos } })
  await eachVersion(folderName, (v) => {
    if (!sameTrip(tripOf(v), trip) || (newest >= 0 && ageOf(v) <= ageOf(all[newest]))) { all.push(slim(v)); return }
    if (newest >= 0) all[newest] = slim(all[newest])
    newest = all.push(v) - 1
  })
  return all
}

const isQuota = (e: unknown): boolean => e instanceof DOMException && e.name === 'QuotaExceededError'

const entryOf = (v: Version): IndexEntry => ({ savedAt: v.orderAt ?? v.savedAt, folderKey: v.folderKey, named: v.reason === 'named' })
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

/** Deletes versions and stores one in a single transaction: all of it happens, or nothing does. */
const swap = (doomed: string[], key: string, v: Version): Promise<void> =>
  versionStore()('readwrite', (s) => new Promise<void>((resolve, reject) => {
    const t = s.transaction
    t.oncomplete = () => resolve()
    t.onabort = () => reject(t.error)
    try {
      for (const k of doomed) s.delete(k)
      s.put(v, key)
    } catch (e) {
      // Without this the deletes would go through on their own.
      t.abort()
      reject(e)
    }
  }))

/** How many versions may go to make room for one when storage is full. */
const MAKE_ROOM_MAX = 5

/**
 * Stores a version when storage is full, in place of as few old ones as will do. Returns the keys that went.
 *
 * First in one transaction, so that every old version is still there when it fails: this trip's oldest unnamed ones
 * go (`first`), then the oldest of any trip that the total could drop too, never another trip's last few. Chromium
 * counts a transaction's writes against the quota but not its deletes, so there this never fits. Only then this
 * trip's own oldest are deleted on their own, one at a time until it fits, down to its newest few (`spare` are those
 * beyond them): they are what its limit would drop next. Other trips' versions never go that way.
 */
async function storeInPlace(key: string, add: Version, first: string[], spare: string[], full: unknown): Promise<string[]> {
  const doomed: string[] = []
  let error = full
  const attempt = async (k: string): Promise<boolean> => {
    doomed.push(k)
    try {
      await swap(doomed, key, add)
      return true
    } catch (e) {
      if (!isQuota(e)) throw e
      error = e
      return false
    }
  }
  for (const k of first.slice(0, MAKE_ROOM_MAX)) if (await attempt(k)) return doomed
  const others = droppable(await readIndex(false)).filter((k) => !doomed.includes(k))
  for (const k of others.slice(0, MAKE_ROOM_MAX - doomed.length)) if (await attempt(k)) return doomed

  const gone: string[] = []
  for (const k of spare) {
    await del(k, versionStore())
    gone.push(k)
    try {
      await set(key, add, versionStore())
      return gone
    } catch (e) {
      if (!isQuota(e)) throw e
      error = e
    }
  }
  await dropEntries(gone)
  throw error
}

/** `full`: not stored because the browser's storage is full. */
export type AddResult = { stored: boolean; refused?: string; full?: boolean }

/** Stores a version; `tidy` is what is left to do once it is kept. */
async function storeOne(v: NewVersion): Promise<{ result: AddResult; tidy?: () => Promise<void> }> {
  try {
    const folderName = folderNameOf(v.folderKey)
    const plan = planAdd(await readForLimits(folderName, tripOf(v)), v, new Date(), crypto.randomUUID())
    const keyOf = (id: string) => versionKey(folderName, id)
    if (plan.refused) return { result: { stored: false, refused: plan.refused } }
    if (plan.relabel) {
      const { id, reason } = plan.relabel
      const old = await get<Version>(keyOf(id), versionStore())
      if (old) await set(keyOf(id), { ...old, reason }, versionStore())
    }
    const { add } = plan
    if (!add) return { result: { stored: false } }
    const key = keyOf(add.id)
    const over = plan.drop.map(keyOf)
    let gone: string[] = []
    try {
      await set(key, add, versionStore())
    } catch (e) {
      if (!isQuota(e)) throw e
      const own = (plan.own ?? []).map(keyOf)
      gone = await storeInPlace(key, add, over.length ? over : own.slice(0, 1), own.slice(0, -VERSION_LIMITS.floor), e)
    }
    const tidy = async () => {
      if (over.length) await delMany(over, versionStore())
      await dropEntries([...over, ...gone])
      await capTotal(key, add)
    }
    return { result: { stored: true }, tidy }
  } catch (e) {
    return { result: { stored: false, ...(isQuota(e) ? { full: true } : {}) } }
  }
}

let turn: Promise<unknown> = Promise.resolve()

/**
 * Keeps a version; never rejects. It answers once the version is stored. Dropping what is over the limits (and the
 * first time, indexing every version) goes on behind it, and the next add waits for that. Tidying that fails is done
 * again at the next add.
 */
export function addVersion(v: NewVersion): Promise<AddResult> {
  const kept = turn.then(() => storeOne(v))
  turn = kept.then(({ tidy }) => tidy?.()).catch((e) => console.warn('Could not tidy up the earlier versions', e))
  return kept.then(({ result }) => result)
}

export async function listVersions(folderName: string, belongs: Belongs): Promise<Version[]> {
  const mine: Version[] = []
  await eachVersion(folderName, (v) => { if (belongs(v.book, v)) mine.push(v) })
  return versionsFor(mine, folderName, belongs)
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
