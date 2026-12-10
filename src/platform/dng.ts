// Finds the embedded JPEG preview inside a DNG (TIFF) file. Pure: no DOM, safe in a worker.
// Browsers cannot decode raw sensor data, so the camera-rendered preview is the photo we show.

export interface DngPreview {
  offset: number
  length: number
  width: number
  height: number
  orientation: number // TIFF/EXIF orientation from IFD0 (previews carry none of their own)
}

const MAX_IFDS = 64

/** Pixel size of a baseline/progressive JPEG, or null if it is not one a browser can decode. */
function jpegSize(b: Uint8Array, start: number, end: number): [number, number] | null {
  if (b[start] !== 0xff || b[start + 1] !== 0xd8) return null
  let p = start + 2
  while (p + 9 < end) {
    if (b[p] !== 0xff) return null
    const m = b[p + 1]
    if (m === 0xff) { p++; continue }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue }
    const len = (b[p + 2] << 8) | b[p + 3]
    if (m === 0xc0 || m === 0xc1 || m === 0xc2) return [(b[p + 7] << 8) | b[p + 8], (b[p + 5] << 8) | b[p + 6]]
    // Any other SOF (lossless C3, hierarchical, arithmetic) is not decodable by browsers.
    if (m >= 0xc3 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return null
    if (m === 0xda || m === 0xd9) return null // scan/EOI before any SOF
    p += 2 + len
  }
  return null
}

export function findDngPreview(buf: ArrayBuffer): DngPreview | null {
  const b = new Uint8Array(buf)
  if (b.length < 8) return null
  const le = b[0] === 0x49 && b[1] === 0x49
  if (!le && !(b[0] === 0x4d && b[1] === 0x4d)) return null
  const dv = new DataView(buf)
  if (dv.getUint16(2, le) !== 42) return null

  const typeSize: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 6: 1, 7: 1, 8: 2, 9: 4, 13: 4, 16: 8 }
  const readVals = (entry: number): number[] => {
    const type = dv.getUint16(entry + 2, le)
    const count = dv.getUint32(entry + 4, le)
    const sz = typeSize[type]
    if (!sz || count > 4096) return []
    const total = sz * count
    const at = total <= 4 ? entry + 8 : dv.getUint32(entry + 8, le)
    if (at + total > b.length) return []
    const out: number[] = []
    for (let i = 0; i < count; i++) {
      if (type === 3 || type === 8) out.push(dv.getUint16(at + 2 * i, le))
      else if (type === 4 || type === 9 || type === 13) out.push(dv.getUint32(at + 4 * i, le))
      else if (sz === 1) out.push(b[at + i])
    }
    return out
  }

  let orientation = 1
  let best: DngPreview | null = null
  const seen = new Set<number>()
  const queue: { off: number; isIfd0: boolean }[] = [{ off: dv.getUint32(4, le), isIfd0: true }]

  while (queue.length && seen.size < MAX_IFDS) {
    const { off, isIfd0 } = queue.shift()!
    if (!off || seen.has(off) || off + 2 > b.length) continue
    seen.add(off)
    const n = dv.getUint16(off, le)
    if (off + 2 + n * 12 + 4 > b.length) continue
    const tags = new Map<number, number[]>()
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12
      tags.set(dv.getUint16(e, le), readVals(e))
    }
    if (isIfd0 && tags.get(274)?.length) orientation = tags.get(274)![0]
    for (const sub of tags.get(330) ?? []) queue.push({ off: sub, isIfd0: false })
    const next = dv.getUint32(off + 2 + n * 12, le)
    if (next) queue.push({ off: next, isIfd0: false })

    const cands: [number, number][] = []
    const jif = tags.get(513)?.[0]
    const jifLen = tags.get(514)?.[0]
    if (jif && jifLen) cands.push([jif, jifLen])
    const comp = tags.get(259)?.[0]
    const strips = tags.get(273) ?? []
    const counts = tags.get(279) ?? []
    if ((comp === 6 || comp === 7) && strips.length === 1 && counts.length === 1) cands.push([strips[0], counts[0]])

    for (const [o, len] of cands) {
      if (o + len > b.length || len < 4) continue
      const size = jpegSize(b, o, o + len)
      if (!size) continue
      const area = size[0] * size[1]
      if (!best || area > best.width * best.height || (area === best.width * best.height && len > best.length)) {
        best = { offset: o, length: len, width: size[0], height: size[1], orientation: 1 }
      }
    }
  }
  return best && { ...best, orientation }
}
