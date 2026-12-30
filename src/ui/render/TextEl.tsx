import type { Element } from '../../core/model'
import { fill } from './common'
import { LABEL, LINE_HEIGHT, PT_TO_MM } from '../../core/style'
import { OUTLINE_EM, boldKind, justifies } from '../../core/textLook'
import { FONT_STACK } from './fonts'

type Text = Extract<Element, { type: 'text' }>

/** Bold by the font's own bold letters or by an outline (see boldKind), never by the browser's own thickening. */
const boldCss = (el: Pick<Text, 'font' | 'color' | 'bold'>) => {
  const kind = boldKind(el.font, el.bold)
  return kind === 'weight' ? { fontWeight: 700 } : kind === 'outline' ? { fontWeight: 400, WebkitTextStroke: `${OUTLINE_EM}em ${el.color}` } : {}
}

type Look = Pick<Text, 'font' | 'sizePt' | 'color' | 'align'> & Partial<Pick<Text, 'text' | 'bold' | 'italic' | 'justify'>>
export const textCss = (el: Look, scale: number) => ({
  fontFamily: FONT_STACK[el.font],
  fontSize: el.sizePt * PT_TO_MM * scale,
  color: el.color,
  textAlign: el.align,
  lineHeight: LINE_HEIGHT,
  whiteSpace: 'pre-wrap' as const,
  overflowWrap: 'anywhere' as const,
  // Letters as wide as in the PDF, so that lines break where it breaks them: some browsers, such as Chrome on Linux,
  // round each to whole pixels. A plain text is left as it is, so that books made before look as they did.
  ...(el.bold || el.italic || el.justify ? { textRendering: 'geometricPrecision' as const } : {}),
  ...boldCss(el),
  // No font here has an italic: the browser slants the letters, which theme.css turns off for the app.
  ...(el.italic ? { fontStyle: 'italic', fontSynthesis: 'style' } : {}),
  // Between words only, as in the PDF: Chromium would also widen the room beside emoji and signs.
  ...(justifies({ ...el, text: el.text ?? '' }) ? { textAlign: 'justify' as const, textJustify: 'inter-word' as const } : {}),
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
