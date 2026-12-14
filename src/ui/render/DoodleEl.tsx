// A doodle on screen: one SVG in the box's mm, a round stroked path per stroke. It fills its element box, so a
// resize preview (which moves only the box) scales the shape and the line widths together, as the PDF does.
import type { DoodleEl } from '../../core/model'
import { strokePath, strokeWidthMm } from '../../core/doodle'

export function DoodleView({ el }: { el: DoodleEl }) {
  const { w, h } = el.box
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" preserveAspectRatio="none" style={{ display: 'block', overflow: 'visible' }}>
      {el.strokes.map((s, i) => (
        <path key={i} d={strokePath(s.pts, w, h)} fill="none" stroke={s.color} strokeWidth={strokeWidthMm(el, s)}
          strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  )
}
