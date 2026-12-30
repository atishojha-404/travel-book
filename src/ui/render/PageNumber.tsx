import type { PageMark } from '../../core/layout/pageNumbers'
import { textCss } from './TextEl'

/** A page's number, for the eye only. Held at its outside, so a browser's rounding of the figures' width doesn't move it there. */
export function PageNumber({ mark, pageW, scale }: { mark: PageMark; pageW: number; scale: number }) {
  const { box, align, text } = mark
  return (
    <div data-testid="page-number" aria-hidden="true" style={{
      ...textCss(mark, scale), whiteSpace: 'nowrap', position: 'absolute', pointerEvents: 'none', userSelect: 'none', top: box.y * scale,
      ...(align === 'left' ? { left: box.x * scale } : { right: (pageW - box.x - box.w) * scale }),
    }}>{text}</div>
  )
}
