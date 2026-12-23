import type { Element } from '../../core/model'
import { fill } from './common'
import { LABEL, LINE_HEIGHT, PT_TO_MM } from '../../core/style'
import { FONT_STACK } from './fonts'

type Text = Extract<Element, { type: 'text' }>

export const textCss = (el: Pick<Text, 'font' | 'sizePt' | 'color' | 'align'>, scale: number) => ({
  fontFamily: FONT_STACK[el.font],
  fontSize: el.sizePt * PT_TO_MM * scale,
  color: el.color,
  textAlign: el.align,
  lineHeight: LINE_HEIGHT,
  whiteSpace: 'pre-wrap' as const,
  overflowWrap: 'anywhere' as const,
})

/** The paper label of a line an export adds to a cover, as the PDF draws it. */
const labelCss = (scale: number) => ({
  display: 'inline-block', whiteSpace: 'nowrap' as const, background: LABEL.paper,
  padding: `${LABEL.padY}em ${LABEL.padX}em`, borderRadius: LABEL.radius * scale,
})

export function TextEl({ el, scale }: { el: Text; scale: number }) {
  return (
    <div style={{ ...fill, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <div data-testid="text" style={textCss(el, scale)}>{el.label ? <span style={labelCss(scale)}>{el.text}</span> : el.text}</div>
    </div>
  )
}
