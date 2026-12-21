// Earlier versions of a book, kept in the browser (IndexedDB via idb-keyval, one database like the other stores).
// The pure parts (planAdd, versionsFor, texts) are tested directly; the wrapper only reads, writes and deletes.
// Records are keyed `<folder name>\u0000<id>`, so a trip's versions are found from the keys alone and no other
// trip's books are ever read.
import { createStore, del, delMany, getMany, keys, set, type UseStore } from 'idb-keyval'
import type { Book } from '../core/model'
import { sameBook } from '../core/serialize'

export type VersionReason =
  | 'auto' | 'before-build' | 'before-page-size' | 'before-style' | 'before-notes' | 'before-fresh' | 'before-restore' | 'before-look' | 'named'

export interface Version {
  id: string; folderName: string; folderKey: string; savedAt: string; reason: VersionReason; label?: string; pages: number; book: Book
}
export interface NewVersion { folderKey: string; reason: VersionReason; label?: string; book: Book }

export const VERSION_LIMITS = { unnamed: 30, named: 20, nameMax: 60 }
export const NAMED_FULL = 'You have 20 named versions; delete one to save another.'

let store: UseStore | null = null
const versionStore = () => (store ??= createStore('travel-book-versions', 'versions'))

/** Folder keys are `<name>|<count>|<bytes>`; the name may itself contain `|`. */
export const folderNameOf = (folderKey: string): string => {
  const parts = folderKey.split('|')
  return parts.length > 2 ? parts.slice(0, -2).join('|') : folderKey
}

const time = (iso: string): number => { const t = Date.parse(iso); return Number.isNaN(t) ? -Infinity : t }

/**
 * What adding a version does: the record to store (or none), the ids to drop, a refusal, or — when a before-*
 * version is skipped because the newest is an auto version of the identical book — that record's new reason.
 */
export interface AddPlan { add: Version | null; drop: string[]; refused?: string; relabel?: { id: string; reason: VersionReason } }

export function planAdd(existing: Version[], v: NewVersion, now: Date, newId: string): AddPlan {
  const folderName = folderNameOf(v.folderKey)
  const mine = existing.filter((e) => e.folderName === folderName)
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
    const unnamed = mine.filter((e) => e.reason !== 'named').sort((a, b) => time(a.savedAt) - time(b.savedAt))
    const over = unnamed.length + 1 - VERSION_LIMITS.unnamed
    if (over > 0) drop = unnamed.slice(0, over).map((e) => e.id)
  }
  return { add, drop }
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

export async function addVersion(v: NewVersion): Promise<{ stored: boolean; refused?: string }> {
  try {
    const folderName = folderNameOf(v.folderKey)
    const all = await readFolder(folderName)
    const plan = planAdd(all, v, new Date(), crypto.randomUUID())
    const key = (id: string) => versionKey(folderName, id)
    if (plan.refused) return { stored: false, refused: plan.refused }
    if (plan.relabel) {
      const { id, reason } = plan.relabel
      const old = all.find((x) => x.id === id)
      if (old) await set(key(id), { ...old, reason }, versionStore())
    }
    if (!plan.add) return { stored: false }
    try {
      await set(key(plan.add.id), plan.add, versionStore())
    } catch (e) {
      if (!isQuota(e)) throw e
      const dropped = new Set(plan.drop)
      const oldest = all
        .filter((x) => x.reason !== 'named' && !dropped.has(x.id))
        .sort((a, b) => time(a.savedAt) - time(b.savedAt))[0]
      await delMany([...plan.drop, ...(oldest ? [oldest.id] : [])].map(key), versionStore())
      await set(key(plan.add.id), plan.add, versionStore())
    }
    if (plan.drop.length) await delMany(plan.drop.map(key), versionStore())
    return { stored: true }
  } catch {
    return { stored: false }
  }
}

export async function listVersions(folderName: string, belongs: Belongs): Promise<Version[]> {
  return versionsFor(await readFolder(folderName), folderName, belongs)
}

export function deleteVersion(v: Pick<Version, 'folderName' | 'id'>): Promise<void> {
  return del(versionKey(v.folderName, v.id), versionStore())
}

export async function deleteAllVersions(folderName: string, belongs: Belongs): Promise<void> {
  await delMany((await listVersions(folderName, belongs)).map((v) => versionKey(v.folderName, v.id)), versionStore())
}
