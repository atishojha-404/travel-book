// Earlier versions of a book, kept in the browser (IndexedDB via idb-keyval, one database like the other stores).
// The pure parts (planAdd, versionsFor, texts) are tested directly; the wrapper only reads, writes and deletes.
import { createStore, del, delMany, entries, set, type UseStore } from 'idb-keyval'
import type { Book } from '../core/model'

export type VersionReason =
  | 'auto' | 'before-build' | 'before-page-size' | 'before-style' | 'before-notes' | 'before-fresh' | 'before-restore' | 'named'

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

export function planAdd(existing: Version[], v: NewVersion, now: Date, newId: string): { add: Version | null; drop: string[]; refused?: string } {
  const folderName = folderNameOf(v.folderKey)
  const mine = existing.filter((e) => e.folderName === folderName)
  const label = v.label?.trim().slice(0, VERSION_LIMITS.nameMax)
  const named = v.reason === 'named'
  if (named && mine.filter((e) => e.reason === 'named').length >= VERSION_LIMITS.named) return { add: null, drop: [], refused: NAMED_FULL }
  if (!named && mine.length) {
    const newest = mine.reduce((a, b) => (time(b.savedAt) > time(a.savedAt) ? b : a))
    if (JSON.stringify(newest.book) === JSON.stringify(v.book)) return { add: null, drop: [] }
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

/** Newest first: same folder name, and the book `belongs` (its photos still match this folder). */
export const versionsFor = (all: Version[], folderName: string, belongs: (b: Book) => boolean): Version[] =>
  all.filter((v) => v.folderName === folderName && belongs(v.book)).sort((a, b) => time(b.savedAt) - time(a.savedAt))

const REASONS: Record<Exclude<VersionReason, 'named'>, string> = {
  auto: 'Every 10 minutes',
  'before-build': 'Before rebuilding the layout',
  'before-page-size': 'Before changing the page size',
  'before-style': 'Before changing the style',
  'before-notes': "Before bringing in friends' notes",
  'before-fresh': 'Before starting fresh',
  'before-restore': 'Before restoring a version',
}
export const reasonText = (v: Pick<Version, 'reason' | 'label'>): string => (v.reason === 'named' ? (v.label ?? '') : REASONS[v.reason])

const timeFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
export function versionTime(iso: string): string {
  const p = Object.fromEntries(timeFormat.formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return `${p.day} ${p.month}, ${p.hour}:${p.minute}`
}
export const pagesText = (n: number): string => `${n} ${n === 1 ? 'page' : 'pages'}`

// ---- storage ---------------------------------------------------------------------------------------

async function readAll(): Promise<Version[]> {
  return (await entries<IDBValidKey, Version>(versionStore())).flatMap(([, v]) => (v?.book && v.folderName ? [v] : []))
}

const isQuota = (e: unknown): boolean => e instanceof DOMException && e.name === 'QuotaExceededError'

export async function addVersion(v: NewVersion): Promise<{ stored: boolean; refused?: string }> {
  try {
    const all = await readAll()
    const plan = planAdd(all, v, new Date(), crypto.randomUUID())
    if (plan.refused) return { stored: false, refused: plan.refused }
    if (!plan.add) return { stored: false }
    if (plan.drop.length) await delMany(plan.drop, versionStore())
    try {
      await set(plan.add.id, plan.add, versionStore())
    } catch (e) {
      if (!isQuota(e)) throw e
      const dropped = new Set(plan.drop)
      const oldest = all
        .filter((x) => x.folderName === plan.add!.folderName && x.reason !== 'named' && !dropped.has(x.id))
        .sort((a, b) => time(a.savedAt) - time(b.savedAt))[0]
      if (!oldest) return { stored: false }
      await del(oldest.id, versionStore())
      await set(plan.add.id, plan.add, versionStore())
    }
    return { stored: true }
  } catch {
    return { stored: false }
  }
}

export async function listVersions(folderName: string, belongs: (b: Book) => boolean): Promise<Version[]> {
  return versionsFor(await readAll(), folderName, belongs)
}

export function deleteVersion(id: string): Promise<void> {
  return del(id, versionStore())
}

export async function deleteAllVersions(folderName: string, belongs: (b: Book) => boolean): Promise<void> {
  await delMany((await listVersions(folderName, belongs)).map((v) => v.id), versionStore())
}
