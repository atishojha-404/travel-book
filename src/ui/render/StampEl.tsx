import type { Element } from '../../core/model'
import { fill } from './common'
import { FONT_STACK } from './fonts'

type Stamp = Extract<Element, { type: 'stamp' }>

/** Font size (mm) so every line fits the stamp: Special Elite is roughly 0.6 em per glyph. */
export function stampFontMm(el: Pick<Stamp, 'box' | 'lines'>): number {
  const n = Math.max(1, el.lines.length)
  const longest = Math.max(1, ...el.lines.map((l) => l.length))
  const pad = 2
  return Math.max(1, Math.min((el.box.h - pad) / (n * 1.15), (el.box.w - pad) / (longest * 0.62)))
}

export function StampEl({ el, scale }: { el: Stamp; scale: number }) {
  return (
    <div data-testid="stamp" style={{
      ...fill, border: `${0.6 * scale}px dashed ${el.color}`, borderRadius: 1.5 * scale, color: el.color, opacity: 0.88,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      fontFamily: FONT_STACK['special-elite'], fontSize: stampFontMm(el) * scale, lineHeight: 1.15,
      whiteSpace: 'nowrap', overflow: 'hidden', boxSizing: 'border-box',
    }}>
      {el.lines.map((l, i) => <div key={i}>{l}</div>)}
    </div>
  )
}
