// Photo colour filters, shared by the screen (SVG feColorMatrix) and the PDF (applyMatrix on canvas pixels).
// A ColorMatrix is 20 numbers in feColorMatrix order: rows R, G, B, A, each [r, g, b, a, offset], offset in 0..1.
import type { FilterId } from './model'

export type ColorMatrix = readonly number[]

/** Matrix that applies `b` first, then `a` (as 5x5 affine matrices). */
function compose(a: ColorMatrix, b: ColorMatrix): ColorMatrix {
  const out: number[] = []
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 5; col++) {
      let v = 0
      for (let k = 0; k < 4; k++) v += a[row * 5 + k] * b[k * 5 + col]
      if (col === 4) v += a[row * 5 + 4]
      out.push(v)
    }
  }
  return out
}

/** The standard SVG saturate matrix. */
function saturate(s: number): ColorMatrix {
  return [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0, 0,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0, 0,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s, 0, 0,
    0, 0, 0, 1, 0,
  ]
}

/** out = c * x + (0.5 - 0.5 * c) per colour channel: contrast about mid-grey. */
function contrast(c: number): ColorMatrix {
  const o = 0.5 - 0.5 * c
  return [c, 0, 0, 0, o, 0, c, 0, 0, o, 0, 0, c, 0, o, 0, 0, 0, 1, 0]
}

/** Adds `d` to every colour channel. */
function lift(d: number): ColorMatrix {
  return [1, 0, 0, 0, d, 0, 1, 0, 0, d, 0, 0, 1, 0, d, 0, 0, 0, 1, 0]
}

function scale(r: number, g: number, b: number): ColorMatrix {
  return [r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0]
}

const grey = [0.2126, 0.7152, 0.0722, 0, 0]

export const FILTERS: Record<FilterId, ColorMatrix> = {
  bw: [...grey, ...grey, ...grey, 0, 0, 0, 1, 0],
  sepia: [0.393, 0.769, 0.189, 0, 0, 0.349, 0.686, 0.168, 0, 0, 0.272, 0.534, 0.131, 0, 0, 0, 0, 0, 1, 0],
  // Faded: desaturate, then flatten the contrast, then lift the blacks.
  faded: compose(lift(0.06), compose(contrast(0.8), saturate(0.75))),
  warm: scale(1.08, 1.02, 0.88),
  cool: scale(0.9, 1, 1.08),
  // Vivid: boost saturation, then a touch of contrast.
  vivid: compose(contrast(1.05), saturate(1.35)),
}

export const FILTER_LABEL: Record<FilterId | 'original', string> = {
  original: 'Original',
  bw: 'Black & white',
  sepia: 'Sepia',
  faded: 'Faded',
  warm: 'Warm',
  cool: 'Cool',
  vivid: 'Vivid',
}

/** Applies `m` in place to RGBA bytes: offsets are scaled by 255, results rounded and clamped to 0..255. */
export function applyMatrix(data: Uint8ClampedArray, m: ColorMatrix): void {
  for (let i = 0; i + 3 < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3]
    for (let row = 0; row < 4; row++) {
      const o = row * 5
      // Uint8ClampedArray rounds (half to even) and clamps on assignment; do both explicitly so it is exact everywhere.
      const v = m[o] * r + m[o + 1] * g + m[o + 2] * b + m[o + 3] * a + m[o + 4] * 255
      data[i + row] = Math.min(255, Math.max(0, Math.round(v)))
    }
  }
}

/** "Brighten for print": a gamma lift per sRGB channel, out = 255 · (in / 255) ^ 0.8. Black and white stay put. */
export const BRIGHTEN_EXPONENT = 0.8

/** The brighten curve as a lookup table, input byte → output byte. */
export const BRIGHTEN_TABLE: Uint8Array = Uint8Array.from({ length: 256 }, (_, i) => Math.round(255 * (i / 255) ** BRIGHTEN_EXPONENT))

/** Applies the brighten curve in place to the colour channels of RGBA bytes; alpha is left alone. */
export function applyBrighten(data: Uint8ClampedArray): void {
  for (let i = 0; i + 3 < data.length; i += 4) {
    data[i] = BRIGHTEN_TABLE[data[i]]
    data[i + 1] = BRIGHTEN_TABLE[data[i + 1]]
    data[i + 2] = BRIGHTEN_TABLE[data[i + 2]]
  }
}

/** The `values` attribute of an feColorMatrix. */
export function matrixValues(m: ColorMatrix): string {
  return m.map((n) => +n.toFixed(6)).join(' ')
}

