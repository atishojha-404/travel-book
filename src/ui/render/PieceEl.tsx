// A travel piece on screen: the same parts the PDF draws (pieceParts), as one SVG in mm. Text is the glyph
// outlines fitSlot gives the PDF, so lines break and cut identically; until HarfBuzz and the fonts are loaded,
// the shapes and icons are drawn without text.
import { Fragment, useMemo, type SVGProps } from 'react'
import type { LangId } from '../../core/lang'
import type { PieceEl as Piece, StyleId } from '../../core/model'
import { icon, pieceParts, type Part } from '../../core/pieces'
import { PT_TO_MM } from '../../core/style'
import { mmToPt } from '../../core/units'
import { bundledStickerUrl } from '../stickers'
import { fill } from './common'
import { FONT_STACK } from './fonts'
import { fitPieceSlot, usePieceFonts } from './pieceFonts'

type Stroke = { fill?: string; stroke?: string; strokeW?: number; dash?: number[] }
const paint = (p: Stroke): Pick<SVGProps<SVGElement>, 'fill' | 'stroke' | 'strokeWidth' | 'strokeDasharray'> => ({
  fill: p.fill ?? 'none',
  ...(p.stroke ? { stroke: p.stroke, strokeWidth: p.strokeW } : {}),
  ...(p.dash ? { strokeDasharray: p.dash.join(' ') } : {}),
})

export function PieceEl({ el, theme, lang }: { el: Piece; theme: StyleId; lang: LangId }) {
  const fonts = usePieceFonts(theme)
  const parts = useMemo(() => pieceParts(el, theme, lang), [el, theme, lang])
  const fitted = useMemo(
    () => parts.map((p) => (p.shape === 'slot' && fonts ? fitPieceSlot(p, fonts) : null)),
    [parts, fonts],
  )
  const { w, h } = el.box
  // Fills the element's box rather than sizing itself from el.box, so a resize preview (which moves only the box)
  // stretches it with the handles; the aspect is locked, so the viewBox scales exactly.
  return (
    <svg data-testid="piece" aria-hidden="true" width="100%" height="100%" viewBox={`0 0 ${w} ${h}`}
      style={{ ...fill, pointerEvents: 'none', overflow: 'visible' }}>
      {parts.map((p, i) => <PartView key={i} p={p} fit={fitted[i]} />)}
    </svg>
  )
}

function PartView({ p, fit }: { p: Part; fit: ReturnType<typeof fitPieceSlot> }) {
  switch (p.shape) {
    case 'rect':
      return <rect x={p.box.x} y={p.box.y} width={p.box.w} height={p.box.h} rx={p.radius || undefined} {...paint(p)} />
    case 'path':
      return <path d={p.d} {...paint(p)} />
    case 'line':
      return <line x1={p.from.x} y1={p.from.y} x2={p.to.x} y2={p.to.y} {...paint({ ...p, fill: undefined })} />
    case 'circle':
      return <circle cx={p.centre.x} cy={p.centre.y} r={p.r} {...paint(p)} />
    case 'icon': {
      const href = bundledStickerUrl(icon(p.twemoji))
      return href
        ? <image href={href} x={p.box.x} y={p.box.y} width={p.box.w} height={p.box.h} preserveAspectRatio="xMidYMid meet" />
        : null
    }
    case 'slot': {
      if (!fit) return null // fonts not loaded yet
      // FittedText's formula, in pt, then scaled to the viewBox's mm.
      const y0 = mmToPt(p.box.y + fit.top) + fit.baselinePt
      return (
        <g data-font={p.font} fill={p.color}>
          {fit.lines.map((l, i) => {
            const at = `scale(${PT_TO_MM}) translate(${mmToPt(p.box.x) + l.x} ${y0 + i * fit.lineHeightPt})`
            return (
              <Fragment key={i}>
                <path data-slot={p.key} d={l.d} transform={at} />
                {/* Letters the app's fonts lack: the device's own, as the PDF gets them. */}
                {l.pics?.map((t, k) => (
                  <text key={k} transform={at} x={t.x + t.width / 2} textAnchor="middle" fontFamily={FONT_STACK[p.font]} fontSize={fit.sizePt} style={{ whiteSpace: 'pre' }}>{t.text}</text>
                ))}
              </Fragment>
            )
          })}
        </g>
      )
    }
  }
}
