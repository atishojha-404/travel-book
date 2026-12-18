import jsQR from 'jsqr'
import { describe, expect, test } from 'vitest'
import { qrMatrix, qrRuns } from '../../src/core/qr'

const PX = 4
const QUIET = 4

/** Renders the matrix with a light quiet zone into RGBA pixels and decodes it with jsQR. */
function decode(m: boolean[][], inversionAttempts: 'dontInvert' | 'attemptBoth' = 'dontInvert'): string | null {
  const side = (m.length + 2 * QUIET) * PX
  const data = new Uint8ClampedArray(side * side * 4).fill(255)
  for (let y = 0; y < m.length; y++) {
    for (let x = 0; x < m.length; x++) {
      if (!m[y][x]) continue
      for (let dy = 0; dy < PX; dy++) {
        for (let dx = 0; dx < PX; dx++) {
          const i = (((y + QUIET) * PX + dy) * side + (x + QUIET) * PX + dx) * 4
          data[i] = data[i + 1] = data[i + 2] = 26
        }
      }
    }
  }
  return jsQR(data, side, side, { inversionAttempts })?.data ?? null
}

const bytes = (s: string) => new TextEncoder().encode(s).length
function linkOfBytes(n: number): string {
  const head = 'https://x.co/'
  let s = head
  for (let i = 0; s.length < n; i++) s += 'abcdefghijklmnopqrstuvwxyz0123456789-_'[i % 38]
  return s
}

const capacities = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213]
describe('qrMatrix', () => {
  test('decodes back exactly for every version 1–10', () => {
    capacities.forEach((n, i) => {
      const v = i + 1
      const link = linkOfBytes(n)
      expect(bytes(link)).toBe(n)
      const m = qrMatrix(link)!
      expect(m.length).toBe(17 + 4 * v)
      expect(decode(m)).toBe(link)
      expect(decode(m, 'attemptBoth')).toBe(link)
      // One byte more no longer fits this version.
      if (v < 10) expect(qrMatrix(linkOfBytes(n + 1))!.length).toBe(17 + 4 * (v + 1))
    })
  })

  test('writes the version information bits, in both copies, for versions 7-10', () => {
    const info: Record<number, number> = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 }
    for (const v of [7, 8, 9, 10]) {
      const m = qrMatrix(linkOfBytes(capacities[v - 1]))!
      const n = m.length
      expect(n).toBe(17 + 4 * v)
      let topRight = 0, bottomLeft = 0
      for (let i = 0; i < 18; i++) {
        if (m[Math.floor(i / 3)][n - 11 + (i % 3)]) topRight |= 1 << i
        if (m[n - 11 + (i % 3)][Math.floor(i / 3)]) bottomLeft |= 1 << i
      }
      expect(topRight).toBe(info[v])
      expect(bottomLeft).toBe(info[v])
    }
  })

  test('decodes back short and varied links', () => {
    for (const link of ['h', 'https://youtu.be/abc', 'HTTP://X.CO/a', 'https://photos.app.goo.gl/AbCdEf123?x=1&y=2#z']) {
      expect(decode(qrMatrix(link)!)).toBe(link)
    }
  })

  test('decodes back many pseudo-random links, using all eight masks', () => {
    // Reads the mask from the format information's second copy, so every mask pattern is proved by a decode.
    const maskOf = (m: boolean[][]) => {
      const n = m.length
      let bits = 0
      for (let i = 0; i < 8; i++) if (m[8][n - 1 - i]) bits |= 1 << i
      for (let i = 8; i < 15; i++) if (m[n - 15 + i][8]) bits |= 1 << i
      return ((bits ^ 0x5412) >> 10) & 7
    }
    const masks = new Set<number>()
    let seed = 7
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    for (let k = 0; k < 200; k++) {
      let link = 'https://'
      const len = 1 + Math.floor(rnd() * 200)
      while (link.length < len + 8) link += String.fromCharCode(33 + Math.floor(rnd() * 94))
      const m = qrMatrix(link)!
      masks.add(maskOf(m))
      expect(decode(m)).toBe(link)
    }
    expect([...masks].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  }, 30_000) // decodes hundreds of codes; slow on a busy machine

  test('encodes UTF-8', () => {
    const link = 'https://example.com/café/कैलाश'
    expect(decode(qrMatrix(link)!)).toBe(link)
  })

  test('refuses more than 213 bytes', () => {
    expect(qrMatrix(linkOfBytes(214))).toBeNull()
    expect(qrMatrix(linkOfBytes(213))).not.toBeNull()
  })

  test('is deterministic and square', () => {
    const a = qrMatrix('https://youtu.be/abc')!
    expect(qrMatrix('https://youtu.be/abc')).toEqual(a)
    for (const row of a) expect(row.length).toBe(a.length)
  })
})

describe('qrRuns', () => {
  test('qrRuns covers every dark module once', () => {
    for (const link of ['https://youtu.be/abc', linkOfBytes(213)]) {
      const m = qrMatrix(link)!
      const grid = m.map((row) => row.map(() => false))
      const runs = qrRuns(m)
      for (const r of runs) {
        expect(r.w).toBeGreaterThan(0)
        for (let x = r.x; x < r.x + r.w; x++) {
          expect(grid[r.y][x]).toBe(false)
          grid[r.y][x] = true
        }
      }
      expect(grid).toEqual(m)
      const byRow = new Map<number, { x: number; w: number }[]>()
      for (const r of runs) byRow.set(r.y, [...(byRow.get(r.y) ?? []), r])
      for (const rs of byRow.values()) {
        rs.sort((p, q) => p.x - q.x)
        for (let i = 1; i < rs.length; i++) expect(rs[i].x).toBeGreaterThan(rs[i - 1].x + rs[i - 1].w)
      }
    }
  })
})
