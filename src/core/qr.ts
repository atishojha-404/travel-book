// A QR code encoder (ISO/IEC 18004): byte mode, UTF-8, error correction level M, versions 1–10.
// Pure and deterministic, no DOM. Made in-house so the app needs no runtime dependency or network.

/** Error correction level M, per version 1–10: EC codewords per block and the block groups [count, data codewords]. */
const EC_M: { ec: number; groups: [number, number][] }[] = [
  { ec: 10, groups: [[1, 16]] },
  { ec: 16, groups: [[1, 28]] },
  { ec: 26, groups: [[1, 44]] },
  { ec: 18, groups: [[2, 32]] },
  { ec: 24, groups: [[2, 43]] },
  { ec: 16, groups: [[4, 27]] },
  { ec: 18, groups: [[4, 31]] },
  { ec: 22, groups: [[2, 38], [2, 39]] },
  { ec: 22, groups: [[3, 36], [2, 37]] },
  { ec: 26, groups: [[4, 43], [1, 44]] },
]

/** Alignment pattern centre coordinates, per version 1–10. */
const ALIGN: number[][] = [
  [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
]

const MAX_VERSION = 10

const dataCodewords = (v: number) => EC_M[v - 1].groups.reduce((n, [c, d]) => n + c * d, 0)
const countBits = (v: number) => (v <= 9 ? 8 : 16)
/** Bytes that fit a version in byte mode: data bits minus the mode indicator and the count. */
const byteCapacity = (v: number) => Math.floor((dataCodewords(v) * 8 - 4 - countBits(v)) / 8)

// ---- GF(256) arithmetic and Reed–Solomon, polynomial 0x11d ----

function gfMul(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

/** Generator polynomial of the given degree (roots α^0 … α^(degree-1)), leading 1 dropped, highest power first. */
function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0)
  result[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root)
      if (j + 1 < degree) result[j] ^= result[j + 1]
    }
    root = gfMul(root, 0x02)
  }
  return result
}

function rsRemainder(data: number[], divisor: number[]): number[] {
  const result = new Array<number>(divisor.length).fill(0)
  for (const b of data) {
    const factor = b ^ (result.shift() as number)
    result.push(0)
    divisor.forEach((coef, i) => { result[i] ^= gfMul(coef, factor) })
  }
  return result
}

// ---- Codewords ----

function codewords(bytes: Uint8Array, v: number): number[] {
  const capacity = dataCodewords(v)
  const bits: number[] = []
  const put = (val: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1) }
  put(0b0100, 4)
  put(bytes.length, countBits(v))
  for (const b of bytes) put(b, 8)
  put(0, Math.min(4, capacity * 8 - bits.length)) // terminator
  while (bits.length % 8) bits.push(0)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((n, b) => (n << 1) | b, 0))
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad)

  const { ec, groups } = EC_M[v - 1]
  const divisor = rsDivisor(ec)
  const blocks: number[][] = []
  const ecBlocks: number[][] = []
  let k = 0
  for (const [count, size] of groups) {
    for (let i = 0; i < count; i++) {
      const block = data.slice(k, k + size)
      k += size
      blocks.push(block)
      ecBlocks.push(rsRemainder(block, divisor))
    }
  }
  const out: number[] = []
  const longest = Math.max(...blocks.map((b) => b.length))
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.length) out.push(b[i])
  for (let i = 0; i < ec; i++) for (const b of ecBlocks) out.push(b[i])
  return out
}

// ---- Matrix ----

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

const bit = (val: number, i: number) => ((val >>> i) & 1) !== 0

class Grid {
  readonly version: number
  readonly size: number
  readonly dark: boolean[][]
  readonly fixed: boolean[][]
  constructor(version: number) {
    this.version = version
    this.size = 17 + 4 * version
    this.dark = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false))
    this.fixed = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false))
  }

  /** x = column, y = row. */
  set(x: number, y: number, isDark: boolean) {
    this.dark[y][x] = isDark
    this.fixed[y][x] = true
  }

  drawFunctionPatterns() {
    const n = this.size
    for (let i = 0; i < n; i++) {
      this.set(6, i, i % 2 === 0)
      this.set(i, 6, i % 2 === 0)
    }
    this.drawFinder(3, 3)
    this.drawFinder(n - 4, 3)
    this.drawFinder(3, n - 4)
    const pos = ALIGN[this.version - 1]
    const last = pos.length - 1
    for (let i = 0; i <= last; i++) {
      for (let j = 0; j <= last; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue
        this.drawAlignment(pos[i], pos[j])
      }
    }
    this.drawFormat(0) // reserves the format areas; redrawn once the mask is chosen
    this.drawVersion()
  }

  /** Finder plus its separator, clipped to the grid. */
  private drawFinder(cx: number, cy: number) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy
        if (x < 0 || y < 0 || x >= this.size || y >= this.size) continue
        const d = Math.max(Math.abs(dx), Math.abs(dy))
        this.set(x, y, d !== 2 && d !== 4)
      }
    }
  }

  private drawAlignment(cx: number, cy: number) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) this.set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
    }
  }

  /** Format information: level M (bits 00) and the mask, BCH(15,5), masked with 0x5412. */
  drawFormat(mask: number) {
    const data = (0b00 << 3) | mask
    let rem = data
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const bits = ((data << 10) | rem) ^ 0x5412
    const n = this.size
    for (let i = 0; i <= 5; i++) this.set(8, i, bit(bits, i))
    this.set(8, 7, bit(bits, 6))
    this.set(8, 8, bit(bits, 7))
    this.set(7, 8, bit(bits, 8))
    for (let i = 9; i < 15; i++) this.set(14 - i, 8, bit(bits, i))
    for (let i = 0; i < 8; i++) this.set(n - 1 - i, 8, bit(bits, i))
    for (let i = 8; i < 15; i++) this.set(8, n - 15 + i, bit(bits, i))
    this.set(8, n - 8, true) // the dark module
  }

  /** Version information for versions 7 and up, BCH(18,6). */
  private drawVersion() {
    if (this.version < 7) return
    let rem = this.version
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
    const bits = (this.version << 12) | rem
    for (let i = 0; i < 18; i++) {
      const a = this.size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      this.set(a, b, bit(bits, i))
      this.set(b, a, bit(bits, i))
    }
  }

  /** Places codewords in the zigzag column pairs; leftover (remainder) modules stay light. */
  drawCodewords(data: number[]) {
    const n = this.size
    let i = 0
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5
      const upward = ((right + 1) & 2) === 0
      for (let vert = 0; vert < n; vert++) {
        const y = upward ? n - 1 - vert : vert
        for (let j = 0; j < 2; j++) {
          const x = right - j
          if (this.fixed[y][x]) continue
          if (i < data.length * 8) this.dark[y][x] = bit(data[i >>> 3], 7 - (i & 7))
          i++
        }
      }
    }
  }

  applyMask(mask: number) {
    const f = MASKS[mask]
    for (let y = 0; y < this.size; y++) {
      for (let x = 0; x < this.size; x++) if (!this.fixed[y][x] && f(x, y)) this.dark[y][x] = !this.dark[y][x]
    }
  }

  /** Penalty score, rules N1–N4. */
  penalty(): number {
    const n = this.size
    const m = this.dark
    let score = 0
    const lines: boolean[][] = []
    for (let y = 0; y < n; y++) lines.push(m[y])
    for (let x = 0; x < n; x++) lines.push(m.map((row) => row[x]))
    for (const line of lines) {
      // N1: runs of 5 or more of one colour.
      let run = 1
      for (let i = 1; i <= n; i++) {
        if (i < n && line[i] === line[i - 1]) run++
        else {
          if (run >= 5) score += 3 + (run - 5)
          run = 1
        }
      }
      // N3: 1:1:3:1:1 finder-like pattern with 4 light modules on either side (outside the grid counts as light).
      const at = (i: number) => (i >= 0 && i < n ? line[i] : false)
      for (let i = -4; i < n; i++) {
        const core = at(i) && !at(i + 1) && at(i + 2) && at(i + 3) && at(i + 4) && !at(i + 5) && at(i + 6)
        if (!core) continue
        const lightBefore = !at(i - 1) && !at(i - 2) && !at(i - 3) && !at(i - 4)
        const lightAfter = !at(i + 7) && !at(i + 8) && !at(i + 9) && !at(i + 10)
        if (lightBefore) score += 40
        if (lightAfter) score += 40
      }
    }
    // N2: 2×2 blocks of one colour.
    for (let y = 0; y < n - 1; y++) {
      for (let x = 0; x < n - 1; x++) {
        const c = m[y][x]
        if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) score += 3
      }
    }
    // N4: dark proportion away from 50%, 10 points per 5%.
    let darkCount = 0
    for (const row of m) for (const c of row) if (c) darkCount++
    const total = n * n
    score += 10 * Math.floor(Math.abs(darkCount * 20 - total * 10) / total)
    return score
  }
}

/** The module grid for the text (true = dark), without the quiet zone; null when it does not fit version 10-M. */
export function qrMatrix(text: string): boolean[][] | null {
  const bytes = new TextEncoder().encode(text)
  let version = 1
  while (version <= MAX_VERSION && byteCapacity(version) < bytes.length) version++
  if (version > MAX_VERSION) return null

  const base = new Grid(version)
  base.drawFunctionPatterns()
  base.drawCodewords(codewords(bytes, version))

  let best: boolean[][] | null = null
  let bestScore = Infinity
  for (let mask = 0; mask < 8; mask++) {
    const g = new Grid(version)
    g.dark.forEach((row, y) => row.splice(0, row.length, ...base.dark[y]))
    g.fixed.forEach((row, y) => row.splice(0, row.length, ...base.fixed[y]))
    g.applyMask(mask)
    g.drawFormat(mask)
    const score = g.penalty()
    if (score < bestScore) {
      bestScore = score
      best = g.dark
    }
  }
  return best
}

/** Each horizontal run of dark modules, in module units (no quiet zone offset). */
export function qrRuns(m: boolean[][]): { x: number; y: number; w: number }[] {
  const runs: { x: number; y: number; w: number }[] = []
  m.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      if (!row[x]) { x++; continue }
      const start = x
      while (x < row.length && row[x]) x++
      runs.push({ x: start, y, w: x - start })
    }
  })
  return runs
}
