// Builds tiny synthetic DNG (TIFF) files in memory for tests and the e2e trip fixture.
// No real photos involved: pixel data is generated, preview JPEGs are passed in by the caller.

export interface DngPart {
  width: number
  height: number
  newSubfileType: number // 0 = main raw image, 1 = reduced-resolution preview
  compression: number // 1 = none, 6 = old JPEG, 7 = JPEG
  photometric: number // 2 = RGB, 6 = YCbCr, 32803 = CFA
  bitsPerSample: number[]
  data: Uint8Array
}

export interface DngSpec {
  ifd0: DngPart
  subIfds?: DngPart[]
  orientation?: number
  bigEndian?: boolean
}

type Val = { type: 1 | 2 | 3 | 4; values: number[] }
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4 } as const

function partEntries(p: DngPart, dataOffset: number): Map<number, Val> {
  const m = new Map<number, Val>()
  m.set(254, { type: 4, values: [p.newSubfileType] })
  m.set(256, { type: 4, values: [p.width] })
  m.set(257, { type: 4, values: [p.height] })
  m.set(258, { type: 3, values: p.bitsPerSample })
  m.set(259, { type: 3, values: [p.compression] })
  m.set(262, { type: 3, values: [p.photometric] })
  m.set(273, { type: 4, values: [dataOffset] })
  m.set(277, { type: 3, values: [p.bitsPerSample.length] })
  m.set(278, { type: 4, values: [p.height] })
  m.set(279, { type: 4, values: [p.data.length] })
  return m
}

function ifdSize(m: Map<number, Val>): number {
  let ext = 0
  for (const v of m.values()) {
    const n = v.values.length * TYPE_SIZE[v.type]
    if (n > 4) ext += n + (n & 1)
  }
  return 2 + m.size * 12 + 4 + ext
}

export function makeDng(spec: DngSpec): Uint8Array {
  const le = !spec.bigEndian
  const parts = [spec.ifd0, ...(spec.subIfds ?? [])]
  // Layout: header | strip data... | IFD0 | sub IFDs...
  let off = 8
  const dataOffsets = parts.map((p) => { const o = off; off += p.data.length + (p.data.length & 1); return o })
  const maps = parts.map((p, i) => partEntries(p, dataOffsets[i]))
  const m0 = maps[0]
  m0.set(274, { type: 3, values: [spec.orientation ?? 1] })
  m0.set(50706, { type: 1, values: [1, 4, 0, 0] }) // DNGVersion
  const model = 'Synthetic Test Camera\0'
  m0.set(50708, { type: 2, values: [...model].map((c) => c.charCodeAt(0)) }) // UniqueCameraModel
  if (parts.length > 1) m0.set(330, { type: 4, values: parts.slice(1).map(() => 0) }) // patched below
  const ifdOffsets: number[] = []
  for (const m of maps) { ifdOffsets.push(off); off += ifdSize(m) }
  if (parts.length > 1) m0.set(330, { type: 4, values: ifdOffsets.slice(1) })

  const out = new Uint8Array(off)
  const dv = new DataView(out.buffer)
  out.set(le ? [0x49, 0x49] : [0x4d, 0x4d], 0)
  dv.setUint16(2, 42, le)
  dv.setUint32(4, ifdOffsets[0], le)
  parts.forEach((p, i) => out.set(p.data, dataOffsets[i]))

  maps.forEach((m, i) => {
    let p = ifdOffsets[i]
    const tags = [...m.keys()].sort((a, b) => a - b)
    dv.setUint16(p, tags.length, le)
    let ext = p + 2 + tags.length * 12 + 4
    p += 2
    for (const tag of tags) {
      const v = m.get(tag)!
      const sz = TYPE_SIZE[v.type]
      dv.setUint16(p, tag, le)
      dv.setUint16(p + 2, v.type, le)
      dv.setUint32(p + 4, v.values.length, le)
      let at = p + 8
      if (v.values.length * sz > 4) { dv.setUint32(p + 8, ext, le); at = ext; ext += v.values.length * sz + ((v.values.length * sz) & 1) }
      v.values.forEach((x, k) => {
        if (sz === 1) dv.setUint8(at + k, x)
        else if (sz === 2) dv.setUint16(at + 2 * k, x, le)
        else dv.setUint32(at + 4 * k, x, le)
      })
      p += 12
    }
    dv.setUint32(p, 0, le) // no next IFD
  })
  return out
}

/** Uncompressed 8-bit RGB IFD0 thumbnail (what many DNGs carry in IFD0). */
export function rgbThumbPart(w: number, h: number): DngPart {
  const data = new Uint8Array(w * h * 3)
  for (let i = 0; i < data.length; i++) data[i] = (i * 7) & 0xff
  return { width: w, height: h, newSubfileType: 1, compression: 1, photometric: 2, bitsPerSample: [8, 8, 8], data }
}

/** Uncompressed 16-bit CFA raw IFD. */
export function rawPart(w: number, h: number): DngPart {
  const data = new Uint8Array(w * h * 2)
  for (let i = 0; i < data.length; i += 2) data[i + 1] = (i >> 4) & 0x0f
  return { width: w, height: h, newSubfileType: 0, compression: 1, photometric: 32803, bitsPerSample: [16], data }
}

export function jpegPreviewPart(jpeg: Uint8Array, w: number, h: number): DngPart {
  return { width: w, height: h, newSubfileType: 1, compression: 7, photometric: 6, bitsPerSample: [8, 8, 8], data: jpeg }
}
