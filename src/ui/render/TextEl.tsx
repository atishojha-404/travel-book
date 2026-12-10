import type { Element } from '../../core/model'
import { fill } from './common'
import { LINE_HEIGHT } from '../../core/style'
import { FONT_STACK, PT_TO_MM } from './fonts'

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

export function TextEl({ el, scale }: { el: Text; scale: number }) {
  return (
    <div style={{ ...fill, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <div data-testid="text" style={textCss(el, scale)}>{el.text}</div>
    </div>
  )
}
