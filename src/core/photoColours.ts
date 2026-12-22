// The colours a cover can take from its photo: the few that stand out most and differ clearly, and plain words for
// them. The same pixels always give the same colours.

/** The most colours offered. */
const MOST = 5
/** The least share of the photo a colour must cover, so stray pixels are not offered. */
const LEAST_SHARE = 0.01
/** How far apart (OKLab) pixels still count as one colour, and how far apart two offered colours are at least. */
const SAME = 0.08
const APART = 0.13

type Lab = readonly [l: number, a: number, b: number]

const linear = (v: number): number => (v <= 10.31475 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4)

/** OKLab of an sRGB colour (0 to 255 each): distances in it are close to how different two colours look. */
function oklab(r8: number, g8: number, b8: number): Lab {
  const r = linear(r8), g = linear(g8), b = linear(b8)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
const apart = (x: Lab, y: Lab): number => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
const chroma = ([, a, b]: Lab): number => Math.hypot(a, b)

/** A set of pixels: how many, and the sums of their channels. */
interface Pile { n: number; r: number; g: number; b: number }
const labOf = ({ n, r, g, b }: Pile): Lab => oklab(r / n, g / n, b / n)
const hexOf = ({ n, r, g, b }: Pile): string => '#' + [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')

/** Up to five clearly different colours ('#rrggbb') of an RGBA picture, the one that stands out most first; none for an empty one. */
export function photoColours(rgba: Uint8ClampedArray, w: number, h: number): string[] {
  // Pixels by their colour's first four bits a channel, then the piles that look alike together, the fullest first.
  const bins = new Map<number, Pile>()
  let total = 0
  for (let i = 0; i < w * h * 4; i += 4) {
    if (rgba[i + 3] < 128) continue
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2]
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const bin = bins.get(key)
    if (bin) { bin.n++; bin.r += r; bin.g += g; bin.b += b } else bins.set(key, { n: 1, r, g, b })
    total++
  }
  const groups: { seed: Lab; pile: Pile }[] = []
  for (const [, bin] of [...bins].sort(([i, x], [j, y]) => y.n - x.n || i - j)) {
    const lab = labOf(bin)
    const near = groups.find((g) => apart(g.seed, lab) < SAME)
    if (!near) { groups.push({ seed: lab, pile: { ...bin } }); continue }
    near.pile.n += bin.n; near.pile.r += bin.r; near.pile.g += bin.g; near.pile.b += bin.b
  }
  // A strong colour stands out though there is less of it.
  const found = groups.filter(({ pile }) => pile.n >= LEAST_SHARE * total)
    .map(({ pile }) => { const lab = labOf(pile); return { pile, lab, weight: Math.sqrt(pile.n / total) * (0.05 + chroma(lab)) } })
    .sort((x, y) => y.weight - x.weight)
  const out: typeof found = []
  for (const c of found) if (out.length < MOST && out.every((o) => apart(o.lab, c.lab) >= APART)) out.push(c)
  return out.map((c) => hexOf(c.pile))
}

/** Hues (degrees in OKLab) up to where each name goes. */
const HUES: readonly [number, string][] = [[12, 'Pink'], [42, 'Red'], [75, 'Orange'], [115, 'Yellow'], [165, 'Green'], [220, 'Teal'], [285, 'Blue'], [325, 'Purple'], [360, 'Pink']]

function nameOf(hex: string): string {
  const lab = oklab(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]))
  const [l, a, b] = lab
  const tone = (name: string, dark: number, light: number) => (l < dark ? `Dark ${name.toLowerCase()}` : l > light ? `Light ${name.toLowerCase()}` : name)
  if (l > 0.95 && chroma(lab) < 0.03) return 'White'
  if (l < 0.2) return 'Black'
  if (chroma(lab) < 0.025) return tone('Grey', 0.42, 0.78)
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360
  const name = HUES.find(([to]) => hue < to)?.[1] ?? 'Pink'
  // Orange and yellow that are dim or dull are called brown, or beige when pale.
  if ((name === 'Orange' || name === 'Yellow') && (l < 0.62 || chroma(lab) < 0.09)) return l > 0.75 ? 'Beige' : tone('Brown', 0.35, 1)
  return tone(name, 0.42, 0.78)
}

/** Words for the colours, no two the same: "Dark blue", "Dark blue 2". */
export function colourNames(hexes: readonly string[]): string[] {
  const seen = new Map<string, number>()
  return hexes.map((hex) => {
    const name = nameOf(hex), n = (seen.get(name) ?? 0) + 1
    seen.set(name, n)
    return n === 1 ? name : `${name} ${n}`
  })
}
