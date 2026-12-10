import type { Element } from '../../core/model'
import { LINE_HEIGHT, STAMP, stampFontMm } from '../../core/style'
import { fill } from './common'
import { FONT_STACK } from './fonts'

type Stamp = Extract<Element, { type: 'stamp' }>

export { stampFontMm }

export function StampEl({ el, scale }: { el: Stamp; scale: number }) {
  return (
    <div data-testid="stamp" style={{
      ...fill, border: `${STAMP.border * scale}px dashed ${el.color}`, borderRadius: STAMP.radius * scale, color: el.color, opacity: STAMP.opacity,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      fontFamily: FONT_STACK['special-elite'], fontSize: stampFontMm(el) * scale, lineHeight: LINE_HEIGHT,
      whiteSpace: 'nowrap', overflow: 'hidden', boxSizing: 'border-box',
    }}>
      {el.lines.map((l, i) => <div key={i}>{l}</div>)}
    </div>
  )
}
