// A small reader for the SVG subset the bundled Twemoji stickers use (path, circle, ellipse, rect
// and groups with a fill and simple transforms), so stickers stay vector in the PDF. Anything else
// returns null and the sticker is rasterised instead.

export type Matrix = [number, number, number, number, number, number]
export interface SvgShape { d: string; fill: string; matrix: Matrix | null }
export interface SvgDrawing { viewBox: [number, number, number, number]; shapes: SvgShape[] }

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', navy: '#000080',
  yellow: '#ffff00', orange: '#ffa500', gray: '#808080', grey: '#808080', gold: '#ffd700', brown: '#a52a2a',
}

/** '#rgb', '#rrggbb' or a basic colour name → '#rrggbb'; null if not understood. */
export function normalizeColor(c: string): string | null {
  const v = c.trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(v)) return v
  if (/^#[0-9a-f]{3}$/.test(v)) return '#' + [...v.slice(1)].map((h) => h + h).join('')
  return NAMED[v] ?? null
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
]

function parseTransform(t: string): Matrix | null {
  let m = IDENTITY
  const re = /(\w+)\s*\(([^)]*)\)/g
  let rest = t
  for (const [whole, fn, args] of t.matchAll(re)) {
    rest = rest.replace(whole, '')
    const a = args.split(/[\s,]+/).filter(Boolean).map(Number)
    if (a.some((x) => !Number.isFinite(x))) return null
    let n: Matrix
    if (fn === 'translate') n = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0]
    else if (fn === 'scale') n = [a[0], 0, 0, a[1] ?? a[0], 0, 0]
    else if (fn === 'matrix' && a.length === 6) n = a as Matrix
    else if (fn === 'rotate') {
      const r = ((a[0] ?? 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r)
      const [cx, cy] = [a[1] ?? 0, a[2] ?? 0]
      n = multiply(multiply([1, 0, 0, 1, cx, cy], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -cx, -cy])
    } else return null
    m = multiply(m, n)
  }
  return rest.trim() ? null : m
}

const attrsOf = (s: string): Record<string, string> =>
  Object.fromEntries([...s.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]))

const ALLOWED = new Set(['xmlns', 'xmlns:xlink', 'xml:space', 'viewBox', 'width', 'height', 'fill', 'transform', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'id', 'version'])

const ellipsePath = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`

/** Parses a sticker SVG into filled shapes; null if it uses anything this reader does not handle. */
export function parseSvg(text: string): SvgDrawing | null {
  const body = text.replace(/<\?xml[^>]*\?>/g, '').replace(/<!--[\s\S]*?-->/g, '')
  const stack: { fill: string | null; matrix: Matrix }[] = []
  const shapes: SvgShape[] = []
  let viewBox: SvgDrawing['viewBox'] | null = null
  for (const m of body.matchAll(/<(\/?)([\w:-]+)([^>]*?)(\/?)>/g)) {
    const [, closing, tag, rawAttrs, selfClose] = m
    if (closing) { stack.pop(); continue }
    const a = attrsOf(rawAttrs)
    if (Object.keys(a).some((k) => !ALLOWED.has(k))) return null
    const parent = stack[stack.length - 1] ?? { fill: '#000000', matrix: IDENTITY }
    let fill = parent.fill
    if (a.fill !== undefined) fill = a.fill === 'none' ? null : normalizeColor(a.fill) ?? 'bad'
    if (fill === 'bad') return null
    let matrix = parent.matrix
    if (a.transform) {
      const t = parseTransform(a.transform)
      if (!t) return null
      matrix = multiply(matrix, t)
    }
    const num = (k: string) => Number(a[k] ?? 0)
    let d: string | null = null
    if (tag === 'svg') {
      const vb = (a.viewBox ?? '').split(/[\s,]+/).map(Number)
      if (vb.length !== 4 || vb.some((x) => !Number.isFinite(x)) || vb[2] <= 0 || vb[3] <= 0) return null
      viewBox = vb as SvgDrawing['viewBox']
    } else if (tag === 'g') { /* group: only carries fill and transform */ }
    else if (tag === 'path') d = a.d ?? ''
    else if (tag === 'circle') d = ellipsePath(num('cx'), num('cy'), num('r'), num('r'))
    else if (tag === 'ellipse') d = ellipsePath(num('cx'), num('cy'), num('rx'), num('ry'))
    else if (tag === 'rect') {
      if (a.rx || a.ry) return null
      d = `M${num('x')} ${num('y')}h${num('width')}v${num('height')}h${-num('width')}Z`
    } else return null
    if (d && fill) shapes.push({ d, fill, matrix: matrix === IDENTITY ? null : matrix })
    if (!selfClose) stack.push({ fill, matrix })
  }
  return viewBox ? { viewBox, shapes } : null
}
