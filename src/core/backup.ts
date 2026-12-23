// What is known of the copies of a book outside the browser: when it was last downloaded, and whether it has changed
// since. Kept with the autosave (never in the book), for folders the app can't write to.
import { MONTHS } from './dates'
import type { Book } from './model'
import { bookKey } from './serialize'

/** The last copy: a download, or the travelbook.json the book was opened from. `key` is the digest of the book in it. */
export interface LastCopy { at: string | null; key: string; by: 'download' | 'file' }
export interface Backup {
  copy?: LastCopy
  /** The digest of the book when the reminder was closed. */
  closedKey?: string
}

/** A short digest of what a book holds, to tell later whether it is still the same one. */
export function digest(book: Book): string {
  const text = bookKey(book)
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${(b >>> 0).toString(36)}-${(a >>> 0).toString(36)}-${text.length.toString(36)}`
}

/** What the browser's store gave back, without anything unusable. */
export function cleanBackup(v: unknown): Backup {
  if (!v || typeof v !== 'object') return {}
  const { copy, closedKey } = v as Partial<Record<keyof Backup, unknown>>
  const c = (copy && typeof copy === 'object' ? copy : {}) as Partial<Record<keyof LastCopy, unknown>>
  const { key, by } = c
  const at = c.at === null ? null : typeof c.at === 'string' && !Number.isNaN(Date.parse(c.at)) ? c.at : undefined
  const ok = at !== undefined && typeof key === 'string' && (by === 'download' || by === 'file')
  return { ...(ok ? { copy: { at, key, by } } : {}), ...(typeof closedKey === 'string' ? { closedKey } : {}) }
}

/** When a copy was made; one from the future was dated by a wrong clock, and counts as old. */
function time(c: LastCopy, now: Date): number {
  const t = c.at ? Date.parse(c.at) : -Infinity
  return t > now.getTime() ? -Infinity : t
}

/**
 * The last copy of a book that is continued from `source`: the later of the one noted with the browser's copy and the
 * travelbook.json at hand; for a book opened from that file, the file, or the download it is.
 */
export function lastCopy(source: 'file' | 'autosave', noted: Backup, file: LastCopy | null, now = new Date()): LastCopy | undefined {
  const { copy } = noted
  if (!file || !copy) return file ?? copy
  if (source === 'file') return copy.key === file.key ? copy : file
  return time(file, now) > time(copy, now) ? file : copy
}

const REMIND_AFTER_MS = 3 * 86_400_000

/** Whether to remind of the book's only being in the browser: it isn't the last copy or as it was when the reminder was closed, and that copy is old. */
export function reminderDue({ copy, closedKey }: Backup, key: string, now = new Date()): boolean {
  if (key === closedKey || key === copy?.key) return false
  return !copy || now.getTime() - time(copy, now) > REMIND_AFTER_MS
}

const two = (n: number) => String(n).padStart(2, '0')
export const clock = (d: Date): string => `${two(d.getHours())}:${two(d.getMinutes())}`

/** 'today at 14:05', 'yesterday at 14:05', '5 Nov at 14:05' or '5 Nov 2025', by this computer's clock. */
export function copyWhen(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const isDay = (back: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).toDateString() === d.toDateString()
  if (isDay(0)) return `today at ${clock(d)}`
  if (isDay(1)) return `yesterday at ${clock(d)}`
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`
  return d.getFullYear() === now.getFullYear() ? `${day} at ${clock(d)}` : `${day} ${d.getFullYear()}`
}
