// Reading a zip a person chose, however large: the list at its end in pieces, and then only the entries asked for, each
// from its own part of the file. What the zip says of itself is not trusted: sizes are checked against the file and
// against what really comes out, and paths are only names, never written to.
import { Inflate } from 'fflate'

export type ZipWhy = 'not-zip' | 'gzip' | 'damaged' | 'split' | 'too-many' | 'locked' | 'method' | 'too-large'
const WORDS: Record<ZipWhy, string> = {
  'not-zip': 'it is not a zip file',
  gzip: 'it is a .tgz file, which this app cannot open: ask for .zip, or unpack it and open the folder',
  damaged: 'it is damaged, or was not downloaded completely',
  split: 'it is one piece of a split zip, which has to be put together first',
  'too-many': 'there are too many files in it',
  locked: 'it is locked with a password',
  method: 'it is packed in a way this app cannot read: unpack it and open the folder',
  'too-large': 'it is far larger than a photo',
}
export class ZipError extends Error {
  readonly why: ZipWhy
  constructor(why: ZipWhy) { super(WORDS[why]); this.name = 'ZipError'; this.why = why }
}

export interface ZipEntry {
  /** '/'-separated, without anything odd in it. */
  path: string
  /** Unpacked and packed, in bytes, as the zip says. */
  size: number
  packed: number
  method: number
  locked: boolean
  /** The checksum of what is in it, as the zip says; none where it says 0. */
  content?: number
  /** Where its own header starts. */
  at: number
  modified: number
}

const MAX_ENTRIES = 300_000
/** The list is read in pieces of so much; no single line of it can be longer than 200 KB. */
const PIECE = 1 << 20
const END = 22, END_SIG = 0x06054b50, FULL16 = 0xffff, FULL32 = 0xffffffff
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const read = async (file: Blob, from: number, to: number) => new Uint8Array(await file.slice(from, to).arrayBuffer())
const big = (v: DataView, at: number): number => Number(v.getBigUint64(at, true))

/** Where the list of entries is. */
async function findList(file: Blob): Promise<{ from: number; size: number; shift: number }> {
  const start = Math.max(0, file.size - END - FULL16 - 1024), tail = await read(file, start, file.size), v = view(tail)
  let at = tail.length - END
  // A comment may hold the signature too: the right one is followed by as much as it says, or a little more.
  for (; at >= 0; at--) if (v.getUint32(at, true) === END_SIG && at + END + v.getUint16(at + 20, true) <= tail.length) break
  if (at < 0) {
    const head = await read(file, 0, 4), h = head.length === 4 ? view(head).getUint32(0, true) : 0
    throw new ZipError(h === 0x04034b50 ? 'damaged' : (h & FULL16) === 0x8b1f ? 'gzip' : 'not-zip')
  }
  const disk = v.getUint16(at + 4, true)
  let size = v.getUint32(at + 12, true), from = v.getUint32(at + 16, true), end = start + at
  if (disk !== 0 && disk !== FULL16) throw new ZipError('split')
  // Some fill in the short fields as well: the longer record is there all the same, between the list and its end.
  if (at >= 20 && v.getUint32(at - 20, true) === 0x07064b50) {
    // The record of a large zip is right before the pointer to it, as a rule; where something was put before the zip, only there.
    for (const place of [big(v, at - 12), end - 20 - 56]) {
      const b = await read(file, Math.max(0, place), Math.max(0, place) + 56)
      if (b.length < 56 || view(b).getUint32(0, true) !== 0x06064b50) continue
      size = big(view(b), 40); from = big(view(b), 48); end = place
      break
    }
  }
  const real = end - size // the list ends where its record begins
  if (!(size >= 0 && from >= 0 && real >= 0) || real < from) throw new ZipError('damaged')
  return { from: real, size, shift: real - from }
}

const utf8 = new TextDecoder('utf-8', { fatal: true }), latin = new TextDecoder('windows-1252')
function nameOf(bytes: Uint8Array): string {
  try { return utf8.decode(bytes) } catch { return latin.decode(bytes) }
}
/** Without a drive, a way up or anything a name should not hold; '' for a folder or nothing. */
function plainPath(name: string): string {
  // eslint-disable-next-line no-control-regex
  const path = name.replace(/\\/g, '/').replace(/[\u0000-\u001f\u007f]/g, ' ')
  return path.endsWith('/') ? '' : path.split('/').filter((p) => p.trim() && p !== '.' && p !== '..').join('/')
}

function dosTime(date: number, time: number): number {
  const t = new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2).getTime()
  return Number.isNaN(t) ? 0 : t
}

/** Calls `each` for every file in the zip, in its order, and `pause` now and then. Throws a ZipError for a zip that can't be trusted. */
export async function readZip(file: Blob, each: (e: ZipEntry) => void, pause?: () => Promise<void>, most = MAX_ENTRIES): Promise<void> {
  const { from, size, shift } = await findList(file), end = from + size
  let piece = new Uint8Array(0), v = view(piece), pieceAt = from, p = 0, count = 0, packedAll = 0
  /** Makes sure the next `n` bytes are at hand. */
  const need = async (n: number) => {
    if (p + n <= piece.length) return
    if (pieceAt + p + n > end) throw new ZipError('damaged')
    pieceAt += p; p = 0
    piece = await read(file, pieceAt, Math.min(end, pieceAt + Math.max(n, PIECE))); v = view(piece)
    if (piece.length < n) throw new ZipError('damaged')
  }
  while (pieceAt + p < end) {
    await need(46)
    if (v.getUint32(p, true) !== 0x02014b50) throw new ZipError('damaged')
    if (++count > most) throw new ZipError('too-many')
    if (pause && count % 2000 === 0) await pause()
    const nameLength = v.getUint16(p + 28, true), extraLength = v.getUint16(p + 30, true), whole = 46 + nameLength + extraLength + v.getUint16(p + 32, true)
    await need(whole)
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), link = (v.getUint32(p + 38, true) >>> 28) === 0xa && v.getUint8(p + 5) === 3
    const crc = v.getUint32(p + 16, true)
    let packed = v.getUint32(p + 20, true), full = v.getUint32(p + 24, true), at = v.getUint32(p + 42, true)
    // Fields too small for a large file are repeated here, only those that need it, in this order.
    for (let x = p + 46 + nameLength, stop = x + extraLength; x + 4 <= stop;) {
      const id = v.getUint16(x, true), next = x + 4 + v.getUint16(x + 2, true)
      if (id === 1 && next <= stop) {
        let y = x + 4
        const take = (was: number) => { if (was !== FULL32 || y + 8 > next) return was; y += 8; return big(v, y - 8) }
        full = take(full); packed = take(packed); at = take(at)
      }
      x = next
    }
    packedAll += packed
    if (at + shift + 30 + packed > from || packedAll > file.size) throw new ZipError('damaged')
    const path = plainPath(nameOf(piece.subarray(p + 46, p + 46 + nameLength)))
    if (path && !link) each({ path, size: full, packed, method, locked: (flags & 0x2041) !== 0 || method === 99, ...(crc ? { content: crc } : {}), at: at + shift, modified: dosTime(v.getUint16(p + 14, true), v.getUint16(p + 12, true)) })
    p += whole
  }
}

/** A photo hardly shrinks when packed: one that claims to have, by a lot, is made to fill the memory. */
const LARGE = 50_000_000, GROWS = 200
/** No photo is larger than this, and a phone could not hold more in memory. */
const MOST = 500_000_000
const STEP = 1 << 16
/** By what the zip says of it, it is no photo. */
export const tooLarge = (e: Pick<ZipEntry, 'size' | 'packed'>): boolean => e.size > MOST || (e.size > LARGE && e.size > e.packed * GROWS)

async function unpack(body: Blob, size: number): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = []
  let got = 0
  const take = (chunk: Uint8Array) => {
    got += chunk.length
    if (got > size) throw new ZipError('damaged')
    if (chunk.length) parts.push(chunk as Uint8Array<ArrayBuffer>)
  }
  let stream: DecompressionStream | null = null
  try { stream = new DecompressionStream('deflate-raw') } catch { /* this browser has none, or not for zips */ }
  try {
    if (stream) {
      const reader = body.stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, Uint8Array>).getReader()
      try {
        for (;;) { const { done, value } = await reader.read(); if (done) break; take(value) }
      } catch (e) { void reader.cancel().catch(() => {}); throw e }
    } else {
      const inflate = new Inflate((chunk) => take(chunk.slice()))
      for (let at = 0; at < body.size; at += STEP) inflate.push(await read(body, at, at + STEP), at + STEP >= body.size)
    }
  } catch (e) {
    // A file that can no longer be read is not a damaged one.
    throw e instanceof DOMException ? e : new ZipError('damaged')
  }
  if (got !== size) throw new ZipError('damaged')
  return new Blob(parts)
}

/** One file out of the zip: a stored one as a part of it, a packed one unpacked into memory, that one alone. */
export async function openEntry(file: Blob, e: ZipEntry, type = ''): Promise<File> {
  if (e.locked) throw new ZipError('locked')
  if (e.method !== 0 && e.method !== 8) throw new ZipError('method')
  if (tooLarge(e)) throw new ZipError('too-large')
  const head = await read(file, e.at, e.at + 30)
  if (head.length < 30 || view(head).getUint32(0, true) !== 0x04034b50) throw new ZipError('damaged')
  const from = e.at + 30 + view(head).getUint16(26, true) + view(head).getUint16(28, true)
  if (from + e.packed > file.size || (e.method === 0 && e.packed !== e.size)) throw new ZipError('damaged')
  const body = file.slice(from, from + e.packed)
  return new File([e.method === 0 ? body : await unpack(body, e.size)], e.path.slice(e.path.lastIndexOf('/') + 1), { type, lastModified: e.modified })
}
