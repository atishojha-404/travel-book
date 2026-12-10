import { Fragment, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import type { Book, Element, Page } from '../../core/model'
import { pageSide } from '../../core/layout/spreads'
import { safeBox } from '../../core/units'
import { KRAFT, LINE_ALPHA, LINE_PITCH_MM, LINE_RGB, LINE_WIDTH_MM, PAPER, PLAIN_PAPER } from '../../core/style'
import { boxStyle } from './common'
import { PhotoEl } from './PhotoEl'
import { StampEl } from './StampEl'
import { StickerEl } from './StickerEl'
import { TapeEl } from './TapeEl'
import { TextEl } from './TextEl'

export { KRAFT, LINE_PITCH_MM, PAPER }

export function background(bg: Page['background'], scale: number): CSSProperties {
  if (bg === 'kraft') return { background: KRAFT }
  if (bg === 'plain') return { background: PLAIN_PAPER }
  const p = LINE_PITCH_MM * scale
  const lw = Math.max(1, LINE_WIDTH_MM * scale)
  const ink = `rgba(${LINE_RGB.join(', ')}, ${LINE_ALPHA})`
  return {
    backgroundColor: PAPER,
    backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${p - lw}px, ${ink} ${p - lw}px, ${ink} ${p}px)`,
  }
}

/** An element's content, sized to fill its (already placed and rotated) box. */
export function ElementContent({ el, book, scale }: { el: Element; book: Book; scale: number }) {
  switch (el.type) {
    case 'photo': return <PhotoEl el={el} scale={scale} />
    case 'text': return <TextEl el={el} scale={scale} />
    case 'sticker': return <StickerEl el={el} userStickers={book.userStickers} />
    case 'tape': return <TapeEl el={el} />
    case 'stamp': return <StampEl el={el} scale={scale} />
  }
}

interface Props extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  page: Page
  book: Book
  scale: number // px per mm
  showGuides?: boolean
  /** Wraps each element (the editor puts ElementBox here); default is a static placed box. */
  renderElement?: (el: Element, content: ReactNode) => ReactNode
}

export function PageView({ page, book, scale, showGuides = false, renderElement, style, ...rest }: Props) {
  const index = book.pages.findIndex((p) => p.id === page.id)
  const side = pageSide(Math.max(0, index))
  const { w, h } = book.trim
  const guide = (b: { x: number; y: number; w: number; h: number }, border: string, name: string) => (
    <div data-guide={name} style={{ position: 'absolute', left: b.x * scale, top: b.y * scale, width: b.w * scale, height: b.h * scale, border, boxSizing: 'border-box', pointerEvents: 'none' }} />
  )
  const safe = safeBox(book, side)
  return (
    <div data-testid="page" data-page-id={page.id} data-index={index} data-side={side} data-kind={page.kind}
      style={{ position: 'relative', width: w * scale, height: h * scale, flex: 'none', ...background(page.background, scale), ...style }} {...rest}>
      {page.elements.map((el) => {
        const content = <ElementContent el={el} book={book} scale={scale} />
        return renderElement
          ? <Fragment key={el.id}>{renderElement(el, content)}</Fragment>
          : <div key={el.id} data-testid="el" data-id={el.id} data-type={el.type} style={boxStyle(el.box, el.rotation, scale)}>{content}</div>
      })}
      {showGuides && (
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          {guide({ x: -book.bleed, y: -book.bleed, w: w + 2 * book.bleed, h: h + 2 * book.bleed }, '1px dashed #d0453a99', 'bleed')}
          {guide({ x: 0, y: 0, w, h }, '1px solid #0006', 'trim')}
          {guide(safe, '1px dashed #3a7bd099', 'safe')}
        </div>
      )}
    </div>
  )
}
