// Zips for the tests, written byte by byte: whole ones as Google Photos and Takeout make them, and damaged or lying ones.
import { crc32, deflateRawSync } from 'node:zlib'

export interface Entry {
  name: string | Uint8Array
  data?: Uint8Array | string
  deflate?: boolean
  /** Leaves the general-purpose UTF-8 flag out. */
  notUtf8?: boolean
  /** What the zip says of it instead of the truth. */
  says?: { size?: number; packed?: number; method?: number; flags?: number; at?: number }
  extra?: Uint8Array
  /** Unix mode, as of a link. */
  mode?: number
  modified?: Date
}
export interface ZipOptions { /** Sizes and places in Zip64 fields; `both`: the end of the zip says them in the short fields as well. */ zip64?: boolean | 'both'; comment?: string; before?: Uint8Array; after?: Uint8Array; disks?: number }

const enc = new TextEncoder()
const bytes = (d: Uint8Array | string = ''): Uint8Array => (typeof d === 'string' ? enc.encode(d) : d)
function pack(...fields: [size: 2 | 4 | 8, value: number][]): Uint8Array {
  const out = new Uint8Array(fields.reduce((n, [s]) => n + s, 0)), v = new DataView(out.buffer)
  let at = 0
  for (const [s, value] of fields) {
    if (s === 2) v.setUint16(at, value, true); else if (s === 4) v.setUint32(at, value, true); else v.setBigUint64(at, BigInt(value), true)
    at += s
  }
  return out
}
const join = (parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}
const BIG = 0xffffffff

export function makeZip(entries: Entry[], { zip64 = false, comment = '', before = new Uint8Array(0), after = new Uint8Array(0), disks = 0 }: ZipOptions = {}): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [before], central: Uint8Array[] = []
  let at = before.length
  const add = (...ps: Uint8Array[]) => { for (const p of ps) { parts.push(p); at += p.length } }
  for (const e of entries) {
    const raw = bytes(e.data), body = e.deflate ? new Uint8Array(deflateRawSync(raw)) : raw, name = bytes(e.name), here = e.says?.at ?? at - before.length
    const method = e.says?.method ?? (e.deflate ? 8 : 0), flags = (e.says?.flags ?? 0) | (e.notUtf8 ? 0 : 0x800), crc = crc32(raw)
    const size = e.says?.size ?? raw.length, packed = e.says?.packed ?? body.length
    const d = e.modified ?? new Date(2024, 10, 5, 10, 0, 0)
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
    const local = zip64 ? pack([2, 1], [2, 16], [8, size], [8, packed]) : new Uint8Array(0)
    add(pack([4, 0x04034b50], [2, 45], [2, flags], [2, method], [2, time], [2, date], [4, crc], [4, zip64 ? BIG : packed], [4, zip64 ? BIG : size], [2, name.length], [2, local.length]), name, local, body)
    const extra = join([...(zip64 ? [pack([2, 1], [2, 24], [8, size], [8, packed], [8, here])] : []), ...(e.extra ? [e.extra] : [])])
    central.push(pack([4, 0x02014b50], [2, 0x0300 | 45], [2, 45], [2, flags], [2, method], [2, time], [2, date], [4, crc], [4, zip64 ? BIG : packed], [4, zip64 ? BIG : size],
      [2, name.length], [2, extra.length], [2, 0], [2, 0], [2, 0], [4, ((e.mode ?? 0o100644) << 16) >>> 0], [4, zip64 ? BIG : here]), name, extra)
  }
  const start = at - before.length, list = join(central), n = entries.length
  add(list)
  if (zip64) {
    const end = at - before.length
    add(pack([4, 0x06064b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, n], [8, n], [8, list.length], [8, start]), pack([4, 0x07064b50], [4, 0], [8, end], [4, 1]))
  }
  add(pack([4, 0x06054b50], [2, disks], [2, disks], ...(zip64 === true ? [[2, 0xffff], [2, 0xffff], [4, BIG], [4, BIG]] as [4, number][] : [[2, n], [2, n], [4, list.length], [4, start]] as [4, number][]), [2, bytes(comment).length]), bytes(comment), after)
  return join(parts)
}

export const zipFile = (name: string, entries: Entry[], o?: ZipOptions): File => new File([makeZip(entries, o)], name, { type: 'application/zip' })
