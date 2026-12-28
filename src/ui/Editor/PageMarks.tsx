// Drawn over a page during a drag: the lines something caught on and the equal distances, or the box drawn to select, with
// what it touches. For the eye only.
import { boxStyle } from '../render/common'
import { useLasso, useMarks } from './dragStore'

export function PageMarks({ pageId, scale }: { pageId: string; scale: number }) {
  const { lines, gaps } = useMarks(pageId), lasso = useLasso(pageId)
  if (!lines.length && !gaps.length && !lasso) return null
  const along = (axis: 'x' | 'y', from: number, to: number, at: number) => axis === 'x'
    ? { left: from * scale, width: (to - from) * scale, top: at * scale }
    : { top: from * scale, height: (to - from) * scale, left: at * scale }
  return (
    <div className="tb-marks" aria-hidden="true" data-testid="marks">
      {/* A line at a place across the page runs down it. */}
      {lines.map((l) => <i key={`${l.axis}${l.at}`} className="tb-marks__line" data-axis={l.axis} data-at={l.at} style={along(l.axis === 'x' ? 'y' : 'x', l.from, l.to, l.at)} />)}
      {gaps.map((g) => <i key={`${g.axis}${g.from}`} className="tb-marks__gap" data-axis={g.axis} style={along(g.axis, g.from, g.to, g.at)} />)}
      {lasso?.on.map((e) => <i key={e.id} className="tb-marks__on" style={boxStyle(e.box, e.rotation, scale)} />)}
      {lasso && <i className="tb-marks__lasso" style={boxStyle(lasso.box, 0, scale)} />}
    </div>
  )
}
