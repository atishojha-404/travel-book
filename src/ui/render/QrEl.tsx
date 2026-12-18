// A QR code on screen: a white rounded card, the code as one path (a rectangle per run of dark modules) and the
// caption on the card, in the style's body font. Laid out by qrLayout, as the PDF does.
import type { QrEl as Qr, StyleId } from '../../core/model'
import { qrMatrix, qrRuns } from '../../core/qr'
import { QR_INK, cleanQrCaption, qrLayout } from '../../core/qrCode'
import { STYLES } from '../../core/styles'
import { PT_TO_MM } from '../../core/style'
import { fill } from './common'
import { FONT_STACK } from './fonts'

const CAPTION_PT = 9
const CARD_RADIUS_MM = 1.5

export function QrEl({ el, scale, theme = 'diary' }: { el: Qr; scale: number; theme?: StyleId }) {
  const { card, module, origin, caption } = qrLayout(el)
  const m = qrMatrix(el.url)
  const d = m ? qrRuns(m).map((r) => `M${origin.x + r.x * module} ${origin.y + r.y * module}h${r.w * module}v${module}h${-r.w * module}z`).join('') : ''
  const text = cleanQrCaption(el.caption ?? '')
  return (
    <div data-testid="qr" style={{ ...fill, background: '#ffffff', borderRadius: CARD_RADIUS_MM * scale, overflow: 'hidden', boxSizing: 'border-box' }}>
      <svg width={card.w * scale} height={card.h * scale} viewBox={`0 0 ${card.w} ${card.h}`} shapeRendering="crispEdges"
        style={{ position: 'absolute', left: 0, top: 0, display: 'block' }} aria-hidden>
        <path d={d} fill={QR_INK} />
      </svg>
      {caption && text && (
        <div style={{
          position: 'absolute', left: caption.x * scale, top: caption.y * scale, width: caption.w * scale, height: caption.h * scale,
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: QR_INK, fontFamily: FONT_STACK[STYLES[theme].bodyFont],
          fontSize: CAPTION_PT * PT_TO_MM * scale, lineHeight: 1, whiteSpace: 'nowrap', padding: `0 ${0.5 * scale}px`, boxSizing: 'border-box',
        }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{text}</span>
        </div>
      )}
    </div>
  )
}
